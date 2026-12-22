"""Live IMAP/SMTP access. Connection settings are supplied only by the desktop."""
import base64
import imaplib
import re
import smtplib
import ssl
from dataclasses import dataclass, field
from datetime import date, timedelta
from email import policy
from email.headerregistry import Address
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

from archive import LIST_LINE, _connect_imap, mailbox_argument, parse_folder_list, safe_parse_mail, search_words, spam_info


class MailError(Exception):
    """Messages suitable for display without leaking credentials or server responses."""


def checked(response):
    status, data = response
    if status != "OK":
        raise MailError("IMAP-Anfrage abgelehnt. Ordner und Berechtigungen prüfen.")
    return data


def number(meta, name):
    match = re.search(rb"\b" + name + rb" (\d+)", meta, re.I)
    return int(match[1]) if match else 0


def select(client, folder, write=False):
    checked(client.select(mailbox_argument(folder), readonly=not write))
    value = client.response("UIDVALIDITY")[1][0]
    if not value:
        raise MailError("Der Server liefert keine Ordnerkennung.")
    return int(value)


def selected_uids(client, folder, keys, write=False):
    """The IMAP numbers of the message keys, which all belong to the folder's current state."""
    if not isinstance(keys, list) or not 0 < len(keys) <= 200 or not all(
            isinstance(key, str) and re.fullmatch(r"[0-9]{1,10}:[0-9]{1,10}", key) for key in keys):
        raise ValueError
    validity = select(client, folder, write)
    if any(int(key.split(":")[0]) != validity for key in keys):
        raise MailError("Der Ordner hat sich geändert. Bitte aktualisieren.")
    return [key.split(":")[1] for key in keys]


def selected_uid(client, folder, key, write=False):
    return selected_uids(client, folder, [key], write)[0]


def folders(client):
    return parse_folder_list(checked(client.list()))


def special_folder(client, role):
    """The folder for sent copies or drafts: the one the server marks, else the one highest in the tree."""
    data = checked(client.list())
    flag = {"sent": rb"\sent", "drafts": rb"\drafts", "trash": rb"\trash"}[role]
    marked = []
    for item in data:
        match = LIST_LINE.match(item[0] if isinstance(item, tuple) else item or b"")
        if match and flag in match["flags"].lower().split():
            marked.append(item)
    # Alphabetical order alone would prefer e.g. "Alt/Gesendet" over "Sent".
    candidates = [f for f in parse_folder_list(marked) if f[2] == role] or [
        f for f in parse_folder_list(data) if f[2] == role]
    return min(candidates, key=lambda f: f[0].count(f[1]) if f[1] else 0)[0] if candidates else None


def remove_draft(client, ref):
    """Delete exactly one superseded draft. Never a plain EXPUNGE: that would also purge what others marked."""
    if not isinstance(ref, dict) or not isinstance(ref.get("folder"), str):
        raise ValueError
    if "UIDPLUS" not in client.capabilities or not any(
            f[0] == ref["folder"] and f[2] == "drafts" for f in folders(client)):
        return
    try:
        uid = selected_uid(client, ref["folder"], ref.get("key"), True)
    except MailError:
        return  # The folder was renumbered: better keep a copy than delete the wrong message.
    checked(client.uid("STORE", uid, "+FLAGS.SILENT", r"(\Deleted)"))
    checked(client.uid("EXPUNGE", uid))


def empty_folder(client, folder, forever=False):
    """Permanently delete everything in a folder: trash or spam, any other one only if asked for (forever)."""
    if not any(f[0] == folder and (forever or f[2] in ("trash", "junk")) for f in folders(client)):
        raise ValueError
    if "UIDPLUS" not in client.capabilities:
        raise MailError("Der Server unterstützt kein gezieltes Löschen (UIDPLUS).")
    select(client, folder, True)
    uids = checked(client.uid("SEARCH", None, "ALL"))[0].split()
    for start in range(0, len(uids), 500):
        chunk = b",".join(uids[start:start + 500]).decode("ascii")
        checked(client.uid("STORE", chunk, "+FLAGS.SILENT", r"(\Deleted)"))
        checked(client.uid("EXPUNGE", chunk))
    return len(uids)


MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def imap_day(day):
    return f"{day.day}-{MONTHS[day.month - 1]}-{day.year}"


def removes_for_good(client, folder):
    """In the trash and spam folder cleaning up deletes; everywhere else it moves to the trash."""
    found = next((f for f in folders(client) if f[0] == folder), None)
    if found is None:
        raise MailError("Ordner nicht gefunden.")
    return found[2] in ("trash", "junk")


def cleanup_find(client, data, shown=100):
    """The messages of exactly one folder (never its subfolders) that meet all criteria."""
    folder = data["folder"]
    since, until, sender, subject = (str(data.get(key) or "").strip()
                                     for key in ("since", "until", "sender", "subject"))
    if any(len(text) > 200 or any(ch in text for ch in "\r\n\0") for text in (sender, subject)):
        raise ValueError
    if not (since or until or sender or subject):
        raise MailError("Bitte mindestens ein Kriterium angeben.")
    criteria = ["UNDELETED"]
    if since:
        criteria += ["SENTSINCE", imap_day(date.fromisoformat(since))]
    if until:  # Including that day; IMAP only knows "before".
        criteria += ["SENTBEFORE", imap_day(date.fromisoformat(until) + timedelta(days=1))]
    permanent = removes_for_good(client, folder)
    if getattr(client, "sock", None):
        client.sock.settimeout(120)
    validity = select(client, folder)
    found = None
    # One search per text: a command can carry only one literal (needed for umlauts).
    for key, text in [(key, text) for key, text in (("FROM", sender), ("SUBJECT", subject)) if text] or [(None, "")]:
        if key:
            client.literal = text.encode("utf8")
            hits = checked(client.uid("SEARCH", "CHARSET", "UTF-8", *criteria, key))
        else:
            hits = checked(client.uid("SEARCH", None, *criteria))
        numbers = set(map(int, hits[0].split()))
        found = numbers if found is None else found & numbers
    newest = sorted(found, reverse=True)[:shown]
    rows = {}
    if newest:
        fields = "(UID BODY.PEEK[HEADER.FIELDS (DATE FROM SUBJECT)])"
        for meta, raw in fetch_parts(checked(client.uid("FETCH", ",".join(map(str, newest)), fields))):
            sender_text, _, subject_text, sent, _ = safe_parse_mail(raw, 0)
            rows[number(meta, b"UID")] = dict(sender=sender_text, subject=subject_text, sent=sent)
    return dict(total=len(found), validity=validity, ids=",".join(number_set(found)), permanent=permanent,
                rows=[rows[i] for i in newest if i in rows])


def cleanup_delete(client, data):
    """Remove exactly the messages that cleanup_find showed; mail that arrived since then stays."""
    folder, ids = data["folder"], data["ids"]
    if not isinstance(ids, str) or not re.fullmatch(r"\d{1,10}(:\d{1,10})?(,\d{1,10}(:\d{1,10})?)*", ids):
        raise ValueError
    parts = ids.split(",")
    total = sum(int(part.split(":")[-1]) - int(part.split(":")[0]) + 1 for part in parts)
    # "forever" skips the trash; the folder is checked in any case.
    permanent = removes_for_good(client, folder) or data.get("forever") is True
    if permanent:
        if "UIDPLUS" not in client.capabilities:
            raise MailError("Der Server unterstützt kein gezieltes Löschen (UIDPLUS).")
    else:
        if "MOVE" not in client.capabilities:
            raise MailError("Der Server unterstützt kein sicheres Verschieben (MOVE).")
        trash = special_folder(client, "trash")
        if not trash:
            raise MailError("Papierkorb fehlt; es wurde nichts gelöscht.")
    if getattr(client, "sock", None):
        client.sock.settimeout(120)
    if select(client, folder, True) != data.get("validity"):
        raise MailError("Der Ordner hat sich geändert. Bitte neu suchen.")
    for start in range(0, len(parts), 500):
        chunk = ",".join(parts[start:start + 500])
        if permanent:
            checked(client.uid("STORE", chunk, "+FLAGS.SILENT", r"(\Deleted)"))
            checked(client.uid("EXPUNGE", chunk))
        else:
            checked(client.uid("MOVE", chunk, mailbox_argument(trash)))
    return dict(count=total, permanent=permanent)


def folder_name(name, delimiter):
    name = name.strip() if isinstance(name, str) else ""
    if not 0 < len(name) <= 100 or any(ord(c) < 32 or c in "*%" for c in name) or (delimiter and delimiter in name):
        raise MailError("Ungültiger Ordnername.")
    return name


def make_folder(client, name, parent):
    existing = folders(client)
    delimiter = next((f[1] for f in existing if f[0] == (parent or "INBOX")), None)
    if parent and (not delimiter or not any(f[0] == parent for f in existing)):
        raise MailError("Hier lässt sich kein Unterordner anlegen.")
    name = folder_name(name, delimiter)
    path = parent + delimiter + name if parent else name
    if any(f[0].casefold() == path.casefold() for f in existing):
        raise MailError("Diesen Ordner gibt es schon.")
    checked(client.create(mailbox_argument(path)))
    client.subscribe(mailbox_argument(path))
    return path


def rename_folder(client, folder, name):
    """Returns (old, new, delimiter). Special folders and folders containing them keep their name."""
    existing = folders(client)
    found = next((f for f in existing if f[0] == folder), None)
    if found is None:
        raise MailError("Ordner nicht gefunden.")
    delimiter = found[1]
    below = [f for f in existing if delimiter and f[0].startswith(folder + delimiter)]
    if folder == "INBOX" or any(f[2] for f in [found, *below]):
        raise MailError("Standardordner und Ordner, die welche enthalten, lassen sich nicht umbenennen.")
    name = folder_name(name, delimiter)
    parent = folder.rpartition(delimiter)[0] if delimiter else ""
    path = parent + delimiter + name if parent else name
    if path == folder or any(f[0].casefold() == path.casefold() and f[0] != folder for f in existing):
        raise MailError("Diesen Ordner gibt es schon.")
    checked(client.rename(mailbox_argument(folder), mailbox_argument(path)))
    client.unsubscribe(mailbox_argument(folder))
    client.subscribe(mailbox_argument(path))
    return folder, path, delimiter


def quota(client):
    if "QUOTA" in client.capabilities:
        try:
            data = checked(client.getquotaroot("INBOX"))[1]
            for line in data:
                match = re.search(rb"\bSTORAGE (\d+) (\d+)", line or b"", re.I)
                if match and int(match[2]):
                    return [int(match[1]), int(match[2])]
        except (imaplib.IMAP4.error, MailError):
            pass
    return None


def fetch_parts(data):
    # IMAP servers may put FLAGS or UID after the literal.
    for i, item in enumerate(data):
        if isinstance(item, tuple):
            meta, raw = item
            if i + 1 < len(data) and isinstance(data[i + 1], bytes):
                meta += b" " + data[i + 1]
            yield meta, raw


def number_set(uids):
    """A compact IMAP sequence set, e.g. 3:7,9."""
    ranges = []
    for uid in sorted(uids):
        if ranges and uid == ranges[-1][1] + 1:
            ranges[-1][1] = uid
        else:
            ranges.append([uid, uid])
    return [str(a) if a == b else f"{a}:{b}" for a, b in ranges]


def server_matches(client, uids, words):
    """Let the server search the given messages; each word on its own, like the archive does."""
    found = set(uids)
    for word in words:
        parts = number_set(found)
        hits = set()
        for start in range(0, len(parts), 500):  # Keep the command line short.
            client.literal = word.encode("utf8")
            data = checked(client.uid("SEARCH", "CHARSET", "UTF-8", "UID", ",".join(parts[start:start + 500]),
                                      "TEXT"))
            hits.update(map(int, data[0].split()))
        found &= hits
    return found


def spam_note(score, flag, dmarc_fail, threshold, reasons=()):
    """Why a mail is suspicious, from the server's rating; empty if it is not."""
    if not (flag or dmarc_fail or (score is not None and score >= threshold)):
        return ""
    parts = []
    if score is not None:
        parts.append(f"{score:.1f}".replace(".", ",") + " Punkte")
    if flag:
        parts.append("vom Server als Spam markiert")
    if dmarc_fail:
        parts.append("Absender nicht bestätigt (DMARC fail)")
    return "Spamverdacht: " + ", ".join(parts) + (" · " + ", ".join(reasons) if reasons else "")


def list_page(client, args, limit, lookup=None, threshold=5):
    """lookup(validity, words) gives the archive's matches and all archived numbers of the folder."""
    validity = select(client, args["folder"])
    start = int(args.get("offset", 0))
    query = args.get("q", "").strip()
    if start < 0 or len(query) > 250 or any(ch in query for ch in "\r\n\0"):
        raise ValueError
    criteria = ["UNDELETED"]
    for key in ("unseen", "flagged"):
        if args.get(key) == "1":
            criteria.append(key.upper())
    # Searching the text on the server is slow: what is archived is searched on this PC instead.
    known = None
    words = search_words(query) if lookup else []
    if words:
        known = lookup(validity, words)
    if query and (known is None or not known[1]):
        criteria.append("TEXT")
        client.literal = query.encode("utf8")
        known = None
    if query and getattr(client, "sock", None):
        client.sock.settimeout(120)
    sort = args.get("sort", "date")
    if "SORT" in client.capabilities:
        order = {"date": "REVERSE DATE", "old": "DATE", "sender": "FROM",
                 "subject": "SUBJECT", "size": "REVERSE SIZE"}[sort]
        data = checked(client.uid("SORT", "(" + order + ")", "UTF-8", *criteria))
        ids = data[0].split()
    else:
        data = checked(client.uid("SEARCH", "CHARSET", "UTF-8", *criteria) if "TEXT" in criteria
                       else client.uid("SEARCH", None, *criteria))
        ids = sorted(data[0].split(), key=int, reverse=sort != "old")
    if known:
        found, archived = known
        numbers = [int(i) for i in ids]
        rest = [n for n in numbers if n not in archived]
        if rest:
            found = found | server_matches(client, rest, words)
        ids = [n for n in numbers if n in found]
    page = [int(i) for i in ids[start:start + limit]]
    rows = {}
    if page:
        fields = ("(UID FLAGS RFC822.SIZE BODY.PEEK[HEADER.FIELDS (DATE FROM TO SUBJECT CONTENT-TYPE "
                  "X-SPAMD-RESULT X-SPAM-STATUS X-SPAM-SCORE X-RSPAMD-SCORE X-SPAM-FLAG "
                  "X-MS-EXCHANGE-ORGANIZATION-SCL AUTHENTICATION-RESULTS)])")
        for meta, raw in fetch_parts(checked(client.uid("FETCH", ",".join(map(str, page)), fields))):
            uid = number(meta, b"UID")
            flags = imaplib.ParseFlags(meta.lower().replace(b"flags (", b"FLAGS ("))
            sender, recipient, subject, sent, _ = safe_parse_mail(raw, 0)
            rating = spam_info(raw)
            rows[uid] = dict(spam=spam_note(rating["score"], rating["flag"], rating["dmarc_fail"], threshold),
                             key=f"{validity}:{uid}", sender=sender, recipient=recipient, subject=subject,
                             sent=sent, size=number(meta, b"RFC822\\.SIZE"), unread=b"\\seen" not in flags,
                             flagged=b"\\flagged" in flags, has_attachments=b"multipart/mixed" in raw.lower())
    return dict(total=len(ids), more=start + limit < len(ids), rows=[rows[i] for i in page if i in rows])


def compose(sender, data, draft):
    message = EmailMessage(policy=policy.SMTP)
    message["From"] = Address(addr_spec=sender)
    recipients = []
    for field_name in ("To", "Cc", "Bcc"):
        value = data.get(field_name.lower(), "").strip()
        if value:
            message[field_name] = value
            header = message[field_name]
            if header.defects or any(not a.domain or not a.username for a in header.addresses):
                raise MailError("Bitte Empfängeradressen prüfen.")
            recipients.extend(a.addr_spec for a in header.addresses)
    if not draft:
        if not recipients:
            raise MailError("Mindestens eine Empfängeradresse ist erforderlich.")
        del message["Bcc"]
    message["Subject"] = data["subject"]
    message["Date"] = formatdate(localtime=True)
    message["Message-ID"] = make_msgid(domain=sender.split("@")[-1])
    if data.get("reference"):
        message["In-Reply-To"] = message["References"] = data["reference"]
    message.set_content(data["body"], cte="quoted-printable")
    for item in data.get("files", []):
        message.add_attachment(base64.b64decode(item["data"], validate=True), maintype="application",
                               subtype="octet-stream", filename=item["name"])
    return message.as_bytes(), list(dict.fromkeys(recipients))


@dataclass(frozen=True)
class Mailbox:
    account: object
    password: str = field(repr=False)
    host: str
    port: int
    sender: str
    smtp_user: str
    smtp_password: str = field(repr=False)

    def connect(self):
        try:
            return _connect_imap(self.account, self.password)
        except (OSError, ValueError, imaplib.IMAP4.error):
            raise MailError("IMAP-Anmeldung fehlgeschlagen. Konto und Verbindung am PC prüfen.") from None

    def tree(self):
        with self.connect() as client:
            items = []
            for name, sep, role, _ in folders(client):
                count = unread = None
                try:
                    status, data = client.status(mailbox_argument(name), "(MESSAGES UNSEEN)")
                    if status == "OK" and data[0]:
                        count = number(data[0], b"MESSAGES")
                        unread = number(data[0], b"UNSEEN")
                except imaplib.IMAP4.error:
                    pass
                items.append([name, sep, role, count, unread])
            return dict(name=self.sender, folders=items, quota=quota(client), sortable="SORT" in client.capabilities,
                        movable="MOVE" in client.capabilities)

    def raw(self, folder, key):
        with self.connect() as client:
            uid = selected_uid(client, folder, key)
            data = checked(client.uid("FETCH", uid, "(UID BODY.PEEK[])"))
            for meta, raw in fetch_parts(data):
                if number(meta, b"UID") == int(uid):
                    return raw
        raise MailError("Nachricht nicht mehr vorhanden. Bitte aktualisieren.")

    def change(self, data):
        folder = data.get("folder")
        with self.connect() as client:
            if data["action"] == "cleanfind":
                return cleanup_find(client, data)
            if data["action"] == "cleandelete":
                return cleanup_delete(client, data)
            if data["action"] == "empty":
                return dict(deleted=empty_folder(client, folder, data.get("forever") is True))
            if data["action"] == "mkfolder":
                return dict(folder=make_folder(client, data["name"], data.get("parent")))
            if data["action"] == "renamefolder":
                return dict(renamed=rename_folder(client, folder, data["name"]))
            action = data["action"]
            if action not in ("move", "seen", "star"):
                raise ValueError
            # One message ("key"), a selection ("keys") or everything in the folder ("all").
            if data.get("all") is True:
                if getattr(client, "sock", None):
                    client.sock.settimeout(120)
                select(client, folder, True)
                # Marking as read only needs the unread ones; their number is then the number changed.
                unread = ("UNSEEN",) if action == "seen" and data["value"] else ()
                uids = list(map(int, checked(client.uid("SEARCH", None, "UNDELETED", *unread))[0].split()))
                parts = number_set(uids)
                chunks = [",".join(parts[i:i + 500]) for i in range(0, len(parts), 500)]
                total = len(uids)
            else:
                keys = data["keys"] if "keys" in data else [data["key"]]
                chunks = [",".join(selected_uids(client, folder, keys, True))]
                total = len(keys)
            if action == "move":
                if "MOVE" not in client.capabilities:
                    raise MailError("Der Server unterstützt kein sicheres Verschieben (MOVE).")
                target = data["target"]
                if target == folder or not any(f[0] == target for f in folders(client)):
                    raise ValueError
                for chunk in chunks:
                    checked(client.uid("MOVE", chunk, mailbox_argument(target)))
            else:
                flag = {"seen": r"(\Seen)", "star": r"(\Flagged)"}[action]
                for chunk in chunks:
                    checked(client.uid("STORE", chunk, "+FLAGS.SILENT" if data["value"] else "-FLAGS.SILENT", flag))
        return dict(count=total)

    def save_copy(self, raw, role):
        with self.connect() as client:
            target = special_folder(client, role)
            if not target:
                raise MailError("Passender IMAP-Ordner fehlt.")
            flags = r"(\Draft \Seen)" if role == "drafts" else r"(\Seen)"
            answer = checked(client.append(mailbox_argument(target), flags, None, raw))
        return target, answer

    def save_draft(self, raw, replace):
        """Store the new version first, then remove the old one; returns where the new one is."""
        target, answer = self.save_copy(raw, "drafts")
        with self.connect() as client:
            if "UIDPLUS" not in client.capabilities:
                return None  # The old version cannot be removed: no automatic saving.
            found = re.search(rb"APPENDUID (\d+) (\d+)", answer[0] if answer and answer[0] else b"", re.I)
            if replace:
                remove_draft(client, replace)
            return dict(folder=target, key=f"{int(found[1])}:{int(found[2])}") if found else None

    def discard_draft(self, data):
        with self.connect() as client:
            remove_draft(client, data["replace"])
        return {}

    def submit(self, data):
        if data["action"] == "discard":
            return self.discard_draft(data)
        draft = data["action"] == "draft"
        raw, recipients = compose(self.sender, data, draft)
        if draft:
            stored = self.save_draft(raw, data.get("replace"))
            return dict(message="Entwurf gespeichert.", draft=stored)
        context = ssl.create_default_context()
        try:
            if self.port == 465:
                smtp = smtplib.SMTP_SSL(self.host, self.port, timeout=30, context=context)
            else:
                smtp = smtplib.SMTP(self.host, self.port, timeout=30)
            try:
                if self.port != 465:
                    smtp.starttls(context=context)
                smtp.login(self.smtp_user, self.smtp_password)
                failures = smtp.sendmail(self.sender, recipients, raw)
            finally:
                smtp.close()
        except smtplib.SMTPAuthenticationError:
            raise MailError("SMTP-Anmeldung fehlgeschlagen. Zugangsdaten am PC prüfen.") from None
        except smtplib.SMTPRecipientsRefused:
            raise MailError("Der SMTP-Server hat alle Empfänger abgelehnt.") from None
        except (OSError, smtplib.SMTPException):
            raise MailError("SMTP-Versand nicht bestätigt. Vor erneutem Versand das Postfach prüfen.") from None
        result = "Vom SMTP-Server angenommen."
        if failures:
            result += " Abgewiesen wurden " + ", ".join(failures)
        if data.get("copy"):
            try:
                self.save_copy(raw, "sent")
            except Exception:
                result += " Die Kopie in Gesendet konnte nicht gespeichert werden."
        if data.get("replace") and not failures:
            try:
                self.discard_draft(data)
            except Exception:
                pass  # The message is sent; a leftover draft is harmless.
        return dict(message=result)
