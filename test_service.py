import tempfile
import threading
import unittest
from pathlib import Path
from threading import Event
from unittest.mock import patch

import archive
import mail_service
import service_management
import updater
import web_access
from archive_set import ArchiveSet
from sync_lock import SyncLock


class ServiceTests(unittest.TestCase):
    def test_command_line(self):
        arguments = service_management.service_arguments(r"C:\Daten\MailArchiv", 15, True)
        self.assertEqual(arguments[-7:], ["--run", "service", "--data", str(Path(r"C:\Daten\MailArchiv").resolve()),
                                           "--interval", "15", "--web"])
        self.assertTrue(service_management.is_own(arguments))
        self.assertFalse(service_management.is_own(["C:\\Other\\other.exe", "--run", "service"]))
        self.assertNotIn("--web", service_management.service_arguments("C:\\x", 30, False))
        with self.assertRaises(ValueError):
            service_management.service_arguments("C:\\x", 0, False)

    def test_one_fetch_at_a_time(self):
        first, second = SyncLock(), SyncLock()
        self.assertTrue(first.acquire())
        answer = []
        thread = threading.Thread(target=lambda: answer.append(second.acquire()))
        thread.start()
        thread.join()
        self.assertEqual(answer, [False])
        first.release()
        thread = threading.Thread(target=lambda: (answer.append(second.acquire()), second.release()))
        thread.start()
        thread.join()
        self.assertEqual(answer, [False, True])

    def test_fetch_uses_saved_passwords_and_reports_problems(self):
        with tempfile.TemporaryDirectory() as data:
            archive_set = ArchiveSet(Path(data) / "Konten")
            for user, password in (("Anna", "geheim"), ("Ben", None), ("Cora", "falsch")):
                account = archive.Account("example.org", 993, user)
                key = archive_set.save_account(account)
                if password:
                    archive_set.remember_password(key, account, password)
            calls = []

            def fake(self, key, account, password, progress, cancelled):
                calls.append((account.user, password))
                if password == "falsch":
                    raise OSError("Anmeldung abgelehnt")
                return (3, 0, [])

            logged = []
            with patch.object(ArchiveSet, "sync", fake):
                problems = mail_service.fetch_all(Path(data), Event(), logged.append)
            self.assertEqual(sorted(calls), [("Anna", "geheim"), ("Cora", "falsch")])  # Ben has no password.
            self.assertEqual(len(problems), 1)
            self.assertIn("Cora", problems[0])
            self.assertIn("3 neu gesichert", logged[-1])
            lock = SyncLock()
            self.assertTrue(lock.acquire())
            try:
                answer = []
                thread = threading.Thread(target=lambda: answer.append(
                    mail_service.fetch_all(Path(data), Event(), logged.append)))
                thread.start()
                thread.join()
                self.assertEqual(answer, [None])  # Skipped: someone else is fetching.
            finally:
                lock.release()

    def test_missing_archive_folder_is_a_problem(self):
        with tempfile.TemporaryDirectory() as data:
            problems = mail_service.fetch_all(Path(data), Event(), lambda text: None)
            self.assertEqual(len(problems), 1)

    def test_update_sets_a_running_old_version_aside(self):
        with tempfile.TemporaryDirectory() as folder:
            old = Path(folder, "SuperNMail.exe.old")
            old.write_bytes(b"running")
            with patch("updater.os.remove", side_effect=PermissionError(5, "Zugriff verweigert")):
                updater.discard(str(old))
            self.assertFalse(old.exists())
            aside = list(Path(folder).glob("SuperNMail.exe.old-*"))
            self.assertEqual([p.read_bytes() for p in aside], [b"running"])
            updater.remove_old_leftovers(folder)
            self.assertEqual(list(Path(folder).iterdir()), [])

    def test_version_of_the_running_service(self):
        with tempfile.TemporaryDirectory() as data:
            self.assertIsNone(mail_service.running_version(data))
            log = mail_service.Log(data)
            log("SuperNMail 1.50.1: Dienst gestartet (Abruf alle 30 Minuten, Webzugriff an).")
            log("SuperNMail 1.52.0: Dienst gestartet (Abruf alle 30 Minuten, Webzugriff an).")
            log("Abruf beendet: 0 neu gesichert")
            self.assertEqual(mail_service.running_version(data), "1.52.0")
            log.path.replace(Path(data, "Dienst.log.1"))
            self.assertEqual(mail_service.running_version(data), "1.52.0")

    def test_web_stays_off_without_setting(self):
        with tempfile.TemporaryDirectory() as data:
            self.assertIsNone(web_access.serve_configured(Path(data), None))


if __name__ == "__main__":
    unittest.main()
