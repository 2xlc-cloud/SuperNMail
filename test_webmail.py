import json
import unittest
from contextlib import closing
from email import policy
from email.parser import BytesParser
from http.client import HTTPConnection
from unittest.mock import MagicMock, patch

import archive
import test_web_access

RAW = (b'From: Anna <anna@example.org>\r\nTo: ben@example.org\r\nSubject: Projekt\r\n'
       b'Date: Wed, 9 Dec 2026 10:23:00 +0100\r\nMessage-ID: <test@example.org>\r\n\r\nHallo Ben')
DATA = dict(action="send", to="Anna <anna@example.org>", cc="team@example.org", bcc="blind@example.org",
            subject="Anfrage", body="Hallo", files=[dict(name="gruss.txt", data="YWJj")], copy=True)


def fake_client():
    c = MagicMock()
    c.__enter__.return_value = c
    c.capabilities = ("MOVE", "SORT")
    c.list.return_value = "OK", [b'() "/" INBOX', b'(\\Sent) "/" Sent', b'(\\Drafts) "/" Drafts',
                                 b'(\\Trash) "/" Trash']
    c.status.return_value = "OK", [b'INBOX (MESSAGES 1 UNSEEN 1)']
    c.select.return_value = "OK", [b"1"]
    c.response.return_value = "UIDVALIDITY", [b"9"]
    c.append.return_value = "OK", [b"saved"]

    def uid(action, *args):
        if action in ("SORT", "SEARCH"):
            return "OK", [b"27"]
        if action == "FETCH":
            return "OK", [(b"1 (UID 27 FLAGS (\\Flagged) RFC822.SIZE 400 BODY[] {120}", RAW), b")"]
        return "OK", [None]
    c.uid.side_effect = uid
    return c


class LiveTests(unittest.TestCase):
    def setUp(self):
        self.fixture = test_web_access.ViewerTests()
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)
        self.server = self.fixture.server
        self.client = fake_client()
        patcher = patch("webmail._connect_imap", return_value=self.client)
        patcher.start()
        self.addCleanup(patcher.stop)
        data = self.server.archive
        for key, account in data.saved_accounts().items():
            data.remember_password(key, account, "saved-" + account.user)
        self.server.shares[self.fixture.keys["Anna"]] = dict(sender="anna@example.org")
        self.server.shares[self.fixture.keys["Ben"]] = dict(sender="ben@example.org", user="ben",
                                                          host="smtp.example.org", password="secret")

    def post(self, data, status=200, origin=True):
        with closing(HTTPConnection(*self.server.server_address, timeout=5)) as http:
            headers = {"Content-Type": "application/json", "Origin": self.server.url[:-1]}
            if not origin:
                headers.pop("Origin")
            data = {"account": "Konto-2#1", **data}
            http.request("POST", "/action", json.dumps(data), headers)
            response = http.getresponse()
            self.assertEqual(response.status, status)
            return response.read()

    def test_isolation(self):
        self.assertEqual(self.fixture.get("/list")["total"], 44)
        self.assertEqual(self.fixture.get("/list?attach=1&since=1800000000")["total"], 0)
        profile = self.fixture.get("/profile")
        self.assertEqual(len(profile), 2)
        self.assertNotIn("secret", json.dumps(profile))
        self.assertNotIn("saved-", json.dumps(profile))
        self.post(DATA, 403, origin=False)
        self.server.shares = {self.fixture.keys["Anna"]: {}}
        self.fixture.get("/tree?live=1&account=Konto-2%231", 403)
        self.post(DATA, 403)
        self.client.uid.assert_not_called()

    @patch("webmail.smtplib.SMTP")
    def test_reuse_saved_credentials(self, smtp):
        self.post(dict(DATA, account="Konto-1#1"))
        smtp.assert_called_once_with("example.org", 587, timeout=30)
        smtp.return_value.login.assert_called_once_with("Anna", "saved-Anna")
        self.server.shares = {self.fixture.keys["Ben"]: {}}
        self.post(dict(DATA, account="Konto-1#1"), 403)
        smtp.assert_called_once()

    def test_replace_draft(self):
        self.client.capabilities = ("MOVE", "SORT", "UIDPLUS")
        self.client.append.return_value = "OK", [b"[APPENDUID 9 31] done"]
        draft = dict(DATA, action="draft", replace=dict(folder="Drafts", key="9:30"))
        answer = json.loads(self.post(draft))
        self.assertEqual(answer["draft"], dict(folder="Drafts", key="9:31"))
        calls = [c.args for c in self.client.uid.call_args_list]
        self.assertEqual(calls, [("STORE", "30", "+FLAGS.SILENT", r"(\Deleted)"), ("EXPUNGE", "30")])
        self.client.expunge.assert_not_called()
        # Only drafts can be removed this way, and only if exactly that one can be expunged.
        self.client.uid.reset_mock()
        self.post(dict(account="Konto-2#1", action="discard", replace=dict(folder="INBOX", key="9:30")))
        self.client.capabilities = ("MOVE", "SORT")
        self.post(dict(action="discard", replace=dict(folder="Drafts", key="9:30")))
        self.assertIsNone(json.loads(self.post(draft))["draft"])
        self.client.uid.assert_not_called()

    def test_empty_folder(self):
        self.client.capabilities = ("MOVE", "SORT", "UIDPLUS")
        self.post(dict(action="empty", folder="INBOX"), 400)
        self.post(dict(action="empty", folder="Sent"), 400)
        self.client.uid.assert_not_called()
        self.assertEqual(json.loads(self.post(dict(action="empty", folder="Trash"))), dict(deleted=1))
        self.assertEqual(self.client.uid.call_args.args, ("EXPUNGE", "27"))
        # Any other folder only when the trash is to be skipped.
        self.client.uid.reset_mock()
        self.assertEqual(json.loads(self.post(dict(action="empty", folder="INBOX", forever=True))), dict(deleted=1))
        self.assertEqual(self.client.uid.call_args.args, ("EXPUNGE", "27"))
        self.client.uid.reset_mock()
        self.post(dict(action="cleandelete", folder="INBOX", ids="2:3", validity=9, forever=True))
        self.assertEqual([c.args[0] for c in self.client.uid.call_args_list], ["STORE", "EXPUNGE"])

    def test_folders(self):
        self.client.list.return_value = "OK", [b'() "/" INBOX', b'() "/" Projekte', b'() "/" Projekte/Alt',
                                               b'(\\Sent) "/" Sent']
        self.client.create.return_value = self.client.rename.return_value = "OK", [b""]
        self.post(dict(action="mkfolder", name="2027", parent="Projekte"))
        self.client.create.assert_called_once_with('"Projekte/2027"')
        for bad in (dict(name="a/b"), dict(name=""), dict(name="Projekte")):
            self.post(dict(action="mkfolder", **bad), 422)
        for folder in ("INBOX", "Sent"):
            self.post(dict(action="renamefolder", folder=folder, name="Neu"), 422)
        self.client.rename.assert_not_called()
        # The archived mails follow, or the next run would store them a second time.
        data = self.server.archive
        path, account = data.account_place("Konto-2#1")
        with closing(archive.connect(path)) as db, db:
            db.execute("UPDATE mails SET folder='Projekte/Alt' WHERE uid=1")
            db.execute("UPDATE mails SET folder='Projekte' WHERE uid=2")
        self.post(dict(action="renamefolder", folder="Projekte", name="Vorhaben"))
        self.client.rename.assert_called_once_with('"Projekte"', '"Vorhaben"')
        with closing(archive.connect(path)) as db:
            found = dict(db.execute("SELECT uid, folder FROM mails WHERE uid IN (1, 2)").fetchall())
        self.assertEqual(found, {1: "Vorhaben/Alt", 2: "Vorhaben"})

    def test_contacts(self):
        path, _ = self.server.archive.account_place("Konto-2#1")
        with closing(archive.connect(path)) as db, db:
            db.execute("UPDATE mails SET recipient='Carla <carla@example.org>, dora@example.org'")
        found = self.fixture.get("/contacts")
        self.assertIn("Carla <carla@example.org>", found)
        self.assertIn("dora@example.org", found)
        self.server.shares = {self.fixture.keys["Anna"]: {}}
        self.assertNotIn("dora@example.org", self.fixture.get("/contacts"))

    def test_search_uses_archive(self):
        path, _ = self.server.archive.account_place("Konto-2#1")
        with closing(archive.connect(path)) as db, db:
            db.execute("UPDATE mails SET folder='INBOX', validity=9")
        asked = []

        def uid(action, *args):
            asked.append((action, args, self.client.literal))
            if action == "SORT":
                return "OK", [b"21 5 30 31"]
            if action == "SEARCH":
                return "OK", [b"31"]
            return "OK", []
        self.client.uid.side_effect = uid
        # Numbers 5 and 21 are archived; only 30 and 31 are left to the server.
        answer = self.fixture.get("/list?live=1&account=Konto-2%231&folder=INBOX&q=Rechnung+21")
        self.assertEqual(answer["total"], 2)
        searches = [args for action, args, _ in asked if action == "SEARCH"]
        self.assertEqual(searches, [("CHARSET", "UTF-8", "UID", "30:31", "TEXT"),
                                    ("CHARSET", "UTF-8", "UID", "31", "TEXT")])
        self.assertNotIn("TEXT", asked[0][1])

    def test_short_search_uses_headers(self):
        path, _ = self.server.archive.account_place("Konto-2#1")
        with closing(archive.connect(path)) as db, db:
            db.execute("UPDATE mails SET body='zz nur im Text', subject='QX' || subject WHERE uid=1")
            db.execute("UPDATE mails SET body='zz nur im Text' WHERE uid=2")
        for query, total in (("qx", 1), ("zz", 0), ("nur", 2), ("zz+nur", 2)):
            found = archive.find_mails(path, query.replace("+", " "))
            self.assertEqual(len(found), total, query)

    def test_move_whole_folder(self):
        numbers = [n for n in range(1, 9001) if n % 3]  # Gaps, so that the number set is long.
        moved = []

        def uid(action, *args):
            if action == "SEARCH":
                return "OK", [" ".join(map(str, numbers)).encode()]
            if action == "MOVE":
                for part in args[0].split(","):
                    first, _, last = part.partition(":")
                    moved.extend(range(int(first), int(last or first) + 1))
                self.assertLess(len(args[0]), 8000)
            return "OK", [None]
        self.client.uid.side_effect = uid
        answer = json.loads(self.post(dict(action="move", folder="INBOX", target="Trash", all=True)))
        self.assertEqual(answer["count"], len(numbers))
        self.assertEqual(moved, numbers)
        self.post(dict(action="expunge", folder="INBOX", all=True), 400)

    def test_cleanup_searches_one_folder_and_deletes_what_it_found(self):
        sent = []

        def uid(action, *args):
            sent.append((action, args, getattr(self.client, "literal", None)))
            self.client.literal = None
            if action == "SEARCH":
                return "OK", [b"1 2 3 7" if "FROM" in args else b"2 3 7 9"]
            if action == "FETCH":
                return "OK", [(b"1 (UID 7 BODY[] {20}", b"Subject: Werbung\r\n\r\n"), b")"]
            return "OK", [None]
        self.client.uid.side_effect = uid
        self.client.capabilities = ("MOVE", "SORT", "UIDPLUS")
        answer = json.loads(self.post(dict(action="cleanfind", folder="INBOX", since="2026-01-05",
                                           until="2026-02-28", sender="Müller", subject="Werbung")))
        self.assertEqual((answer["total"], answer["ids"], answer["permanent"]), (3, "2:3,7", False))
        searches = [(args, literal) for action, args, literal in sent if action == "SEARCH"]
        self.assertEqual([literal for _, literal in searches], ["Müller".encode(), b"Werbung"])
        for args, _ in searches:  # Both days included.
            self.assertIn("5-Jan-2026", args)
            self.assertIn("1-Mar-2026", args)
        self.client.select.assert_called_with('"INBOX"', readonly=True)
        sent.clear()
        data = dict(action="cleandelete", folder="INBOX", ids="2:3,7", validity=9)
        self.assertEqual(json.loads(self.post(data)), {"count": 3, "permanent": False})
        self.assertEqual([(action, args) for action, args, _ in sent], [("MOVE", ("2:3,7", '"Trash"'))])
        sent.clear()
        self.assertEqual(json.loads(self.post(dict(data, folder="Trash")))["permanent"], True)
        self.assertEqual([action for action, _, _ in sent], ["STORE", "EXPUNGE"])
        sent.clear()
        self.post(dict(data, validity=8), 422)  # The folder was renumbered in the meantime.
        self.post(dict(data, ids="1:*"), 400)
        self.post(dict(action="cleanfind", folder="INBOX"), 422)  # No criterion: not the whole folder.
        self.assertEqual(sent, [])

    def test_mark_whole_folder_as_read(self):
        sent = []

        def uid(action, *args):
            sent.append((action, args))
            return "OK", [b"4 5 6 9" if action == "SEARCH" else None]
        self.client.uid.side_effect = uid
        answer = json.loads(self.post(dict(action="seen", value=True, folder="INBOX", all=True)))
        self.assertEqual(answer, {"count": 4})
        self.assertEqual(sent, [("SEARCH", (None, "UNDELETED", "UNSEEN")),
                                ("STORE", ("4:6,9", "+FLAGS.SILENT", r"(\Seen)"))])

    def test_spam_mark(self):
        head = (b"Subject: x\r\nX-Spamd-Result: default: False [7.20 / 15.00];\r\n R_BAD(3.00)\r\n\r\n")

        def uid(action, *args):
            if action in ("SORT", "SEARCH"):
                return "OK", [b"1"]
            self.assertIn("X-SPAMD-RESULT", args[1])
            return "OK", [(b"1 (UID 1 FLAGS () RFC822.SIZE 10 BODY[HEADER] {9}", head), b")"]
        self.client.uid.side_effect = uid
        path = "/list?live=1&account=Konto-2%231&folder=INBOX"
        self.assertEqual(self.fixture.get(path)["rows"][0]["spam"], "Spamverdacht: 7,2 Punkte")
        with patch.object(self.server, "spam_threshold", return_value=8):
            self.assertEqual(self.fixture.get(path)["rows"][0]["spam"], "")

    def test_live(self):
        get = self.fixture.get
        self.assertEqual(get("/tree?live=1&account=Konto-2%231")["folders"][0][-1], 1)
        m = get("/list?live=1&account=Konto-2%231&folder=INBOX&unseen=1&q=Projekt")["rows"][0]
        self.assertTrue(m["unread"] and m["flagged"])
        self.assertEqual(m["key"], "9:27")
        self.assertEqual(m["size"], 400)
        self.assertEqual(get("/mail?live=1&account=Konto-2%231&folder=INBOX&key=9:27")["body"], "Hallo Ben")
        self.assertEqual(get("/eml?live=1&account=Konto-2%231&folder=INBOX&key=9:27"), RAW)
        data = dict(key="9:27", folder="INBOX", value=True)
        self.post(dict(data, action="seen"))
        self.client.uid.assert_called_with("STORE", "27", "+FLAGS.SILENT", r"(\Seen)")
        self.post(dict(data, action="move", target="Trash"))
        self.client.uid.assert_called_with("MOVE", "27", '"Trash"')
        many = dict(folder="INBOX", keys=["9:27", "9:28"])
        self.post(dict(many, action="move", target="Trash"))
        self.client.uid.assert_called_with("MOVE", "27,28", '"Trash"')
        self.post(dict(many, action="seen", value=False))
        self.client.uid.assert_called_with("STORE", "27,28", "-FLAGS.SILENT", r"(\Seen)")
        self.client.uid.reset_mock()
        for keys in ([], ["9:27", "9:1,9:2"], "9:27"):
            self.post(dict(many, action="move", target="Trash", keys=keys), 400)
        self.post(dict(many, action="move", target="Trash", keys=["9:27", "8:28"]), 422)
        self.post(dict(data, action="move", target="Trash", key="8:27"), 422)
        self.client.uid.assert_not_called()

    @patch("webmail.smtplib.SMTP")
    def test_smtp(self, smtp):
        self.post(DATA)
        server = smtp.return_value
        server.starttls.assert_called_once()
        server.login.assert_called_once_with("ben", "secret")
        sender, recipients, raw = server.sendmail.call_args.args
        self.assertEqual(sender, "ben@example.org")
        self.assertIn("blind@example.org", recipients)
        msg = BytesParser(policy=policy.default).parsebytes(raw)
        self.assertNotIn("Bcc", msg)
        self.assertEqual(next(msg.iter_attachments()).get_payload(decode=True), b"abc")
        self.client.append.assert_called_once_with('"Sent"', r"(\Seen)", None, raw)

    @patch("webmail.smtplib.SMTP")
    def test_sent_copy_folder(self, smtp):
        for folders, target in (
                # Without flags the top folder wins, also if another one sorts first.
                ([b'() "/" "old/Gesendet"', b'() "/" Sent'], '"Sent"'),
                # The server's mark wins over the position in the tree.
                ([b'() "/" Sent', b'(\\Sent) "/" "INBOX/Gesendet"'], '"INBOX/Gesendet"')):
            self.client.list.return_value = "OK", folders
            self.client.append.reset_mock()
            self.post(DATA)
            self.assertEqual(self.client.append.call_args.args[0], target)

    @patch("webmail.smtplib.SMTP")
    def test_draft(self, smtp):
        self.post(dict(DATA, action="draft"))
        self.assertEqual(self.client.append.call_args.args[0], '"Drafts"')
        self.assertIn(b"Bcc: blind@example.org", self.client.append.call_args.args[3])
        self.post(dict(DATA, subject="Hi\r\nCc: other@example.org"), 400)
        smtp.assert_not_called()
