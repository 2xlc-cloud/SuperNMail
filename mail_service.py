"""SuperNMail as a Windows service: fetches the mail and serves the webmailer without anyone logged in.

Runs as `SuperNMail.exe --run service --data <folder> --interval <minutes> [--web]`. It has to run under the
Windows account that set up SuperNMail, because the saved passwords can only be read by that account.
"""
import os
import re
import sqlite3
import sys
import threading
import time
from argparse import ArgumentParser
from pathlib import Path
from threading import Event

import pushover
from app_info import APP_NAME, VERSION_TEXT
from archive_set import ArchiveSet
from settings import Settings
from sync_lock import SyncLock

SERVICE_NAME = "SuperNMail"
LOG = "Dienst.log"
LOG_LIMIT = 1_000_000
FIRST_RUN = 60  # Seconds after the start, so a fetch follows soon after Windows started.


def dispatch_service(run):
    import ctypes
    from ctypes import wintypes

    start_pending, stop_pending, running, stopped = 2, 3, 4, 1
    accept_stop_and_shutdown = 0x01 | 0x04
    control_stop, control_shutdown, control_interrogate = 1, 5, 4
    error_service_exception = 1064
    service_type = 0x10  # SERVICE_WIN32_OWN_PROCESS
    main_callback = ctypes.WINFUNCTYPE(None, wintypes.DWORD, ctypes.POINTER(wintypes.LPWSTR))
    control_callback = ctypes.WINFUNCTYPE(wintypes.DWORD, wintypes.DWORD, wintypes.DWORD,
                                          wintypes.LPVOID, wintypes.LPVOID)

    class ServiceEntry(ctypes.Structure):
        _fields_ = [("name", wintypes.LPWSTR), ("callback", main_callback)]

    class ServiceStatus(ctypes.Structure):
        _fields_ = [(name, wintypes.DWORD) for name in
                    ("type", "state", "controls", "exit_code", "service_exit", "checkpoint", "wait_hint")]

    advapi = ctypes.WinDLL("advapi32", use_last_error=True)
    advapi.StartServiceCtrlDispatcherW.argtypes = (ctypes.POINTER(ServiceEntry),)
    advapi.StartServiceCtrlDispatcherW.restype = wintypes.BOOL
    advapi.RegisterServiceCtrlHandlerExW.argtypes = (wintypes.LPCWSTR, control_callback, wintypes.LPVOID)
    advapi.RegisterServiceCtrlHandlerExW.restype = wintypes.HANDLE
    advapi.SetServiceStatus.argtypes = (wintypes.HANDLE, ctypes.POINTER(ServiceStatus))
    advapi.SetServiceStatus.restype = wintypes.BOOL

    stop = Event()
    status_lock = threading.Lock()
    handle = None
    current = start_pending
    exit_code = 0

    def report(state, code=0):
        nonlocal current
        current = state
        pending = state in (start_pending, stop_pending)
        status = ServiceStatus(service_type, state, accept_stop_and_shutdown if state == running else 0,
                               code, 0, int(pending), 30_000 if pending else 0)
        advapi.SetServiceStatus(handle, ctypes.byref(status))

    @control_callback
    def control(code, _event_type, _event_data, _context):
        if code in (control_stop, control_shutdown):
            with status_lock:
                if current == running:
                    report(stop_pending)
                    stop.set()
            return 0
        return 0 if code == control_interrogate else 120

    @main_callback
    def service_main(_argc, _argv):
        nonlocal handle, exit_code
        handle = advapi.RegisterServiceCtrlHandlerExW(SERVICE_NAME, control, None)
        if not handle:
            exit_code = ctypes.get_last_error()
            return
        with status_lock:
            report(start_pending)
            report(running)
        try:
            run(stop)
        except Exception:
            exit_code = error_service_exception
        finally:
            with status_lock:
                report(stopped, exit_code)

    entries = (ServiceEntry * 2)(ServiceEntry(SERVICE_NAME, service_main), ServiceEntry())
    if not advapi.StartServiceCtrlDispatcherW(entries):
        raise ctypes.WinError(ctypes.get_last_error())
    return exit_code


def archive_folder(data):
    chosen = Settings(Path(data))["database"]
    if chosen and not chosen.lower().endswith(".sqlite3"):
        return Path(chosen)
    return Path(data) / "Konten"


class Log:
    def __init__(self, data):
        self.path = Path(data) / LOG

    def __call__(self, text):
        try:
            if self.path.exists() and self.path.stat().st_size > LOG_LIMIT:
                self.path.replace(self.path.with_suffix(".log.1"))
            with open(self.path, "a", encoding="utf-8") as file:
                file.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')}  {text}\n")
        except OSError:
            pass


def running_version(data):
    """The version that last reported its start in the service log; None if the log tells nothing."""
    for name in (LOG, Path(LOG).with_suffix(".log.1").name):
        try:
            text = (Path(data) / name).read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        found = re.findall(rf"{re.escape(APP_NAME)} (\S+): Dienst gestartet", text)
        if found:
            return found[-1]
    return None


def fetch_all(data, stop, log):
    """One round: every account with a saved password. Returns the texts of the problems."""
    folder = archive_folder(data)
    if not folder.is_dir():
        log(f"Archivordner nicht gefunden: {folder}")
        return [f"Archivordner nicht gefunden: {folder}"]
    lock = SyncLock()
    if not lock.acquire():
        log("Übersprungen: Ein anderer Abruf läuft gerade.")
        return None
    problems, saved = [], 0
    try:
        archive = ArchiveSet(folder)
        for key, account in archive.saved_accounts().items():
            if stop.is_set():
                break
            try:
                password = archive.account_password(key)
            except (OSError, ValueError, sqlite3.Error) as error:
                problems.append(f"{account.user}: Passwort nicht lesbar ({error})")
                continue
            if not password:
                continue
            try:
                result = archive.sync(key, account, password, lambda *_: None, stop)
                saved += result[0]
                if result[2]:
                    problems.append(f"{account.user}: {len(result[2])} Ordner nicht lesbar "
                                    f"({', '.join(map(str, result[2][:3]))})")
            except Exception as error:
                problems.append(f"{account.user}: {pushover.describe(error, account.host)}")
    finally:
        lock.release()
    log(f"Abruf beendet: {saved} neu gesichert" + (f", {len(problems)} Problem(e): {'; '.join(problems)}" if problems else ""))
    return problems


def run(data, minutes, web, stop, log=None):
    """The service's work until stop is set."""
    data = Path(data)
    log = log or Log(data)
    log(f"{APP_NAME} {VERSION_TEXT}: Dienst gestartet (Abruf alle {minutes} Minuten, Webzugriff {'an' if web else 'aus'}).")
    server, web_due, web_note = None, 0, None
    due = time.monotonic() + FIRST_RUN
    try:
        while not stop.wait(2):
            if web and server is None and time.monotonic() >= web_due:
                # Tried again every half minute: the port may be held by the program for now (it lets go of it
                # as soon as it sees the service), or the webmailer may be switched on in the program later.
                web_due = time.monotonic() + 30
                try:
                    import web_access
                    server = web_access.serve_configured(data, ArchiveSet(archive_folder(data)))
                    note = ("Webzugriff gestartet: " + server.url) if server else \
                        "Webzugriff ist im Programm nicht eingeschaltet (Postfächer wählen und Start drücken)."
                except Exception as error:
                    note = f"Webzugriff konnte nicht gestartet werden: {error}"
                if note != web_note:
                    log(note)
                    web_note = note
            if time.monotonic() < due:
                continue
            due = time.monotonic() + minutes * 60
            problems = fetch_all(data, stop, log)
            if problems is not None and not stop.is_set():
                pushover.report(data, problems)
    finally:
        if server:
            server.shutdown()
            server.server_close()
        log("Dienst beendet.")


def main(argv=None):
    parser = ArgumentParser(description=f"{APP_NAME}-Dienst")
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--interval", type=int, default=30, help="Minuten zwischen zwei Abrufen")
    parser.add_argument("--web", action="store_true", help="Webzugriff im Dienst bereitstellen")
    parser.add_argument("--console", action="store_true", help="Zum Testen im Vordergrund")
    args = parser.parse_args(argv)
    if not 1 <= args.interval <= 1440:
        parser.error("Der Abstand muss 1 bis 1440 Minuten betragen.")
    if not args.data.is_absolute():
        parser.error("Bitte einen absoluten Datenordner angeben.")
    if args.console:
        try:
            run(args.data, args.interval, args.web, Event(), print)
        except KeyboardInterrupt:
            pass
        return 0
    os.chdir(args.data)
    return dispatch_service(lambda stop: run(args.data, args.interval, args.web, stop))


if __name__ == "__main__":
    sys.exit(main())
