"""Installs and manages the SuperNMail Windows service through the Windows service interface (needs admin rights)."""
import ctypes
import os
import subprocess
import sys
from contextlib import contextmanager
from ctypes import wintypes
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from time import monotonic, sleep

from app_info import APP_NAME
from service_accounts import validate_service_logon

SERVICE_NAME = "SuperNMail"
FROZEN = bool(getattr(sys, "frozen", False))
SC_MANAGER_CONNECT = 0x0001
SC_MANAGER_CREATE_SERVICE = 0x0002
SERVICE_QUERY_CONFIG = 0x0001
SERVICE_CHANGE_CONFIG = 0x0002
SERVICE_QUERY_STATUS = 0x0004
SERVICE_START = 0x0010
SERVICE_STOP = 0x0020
DELETE = 0x00010000
SERVICE_WIN32_OWN_PROCESS = 0x0010
SERVICE_AUTO_START = 2
SERVICE_DEMAND_START = 3
SERVICE_ERROR_NORMAL = 1
SERVICE_CONTROL_STOP = 1
SERVICE_NO_CHANGE = 0xFFFFFFFF
ERROR_SERVICE_DOES_NOT_EXIST = 1060
ERROR_SERVICE_MARKED_FOR_DELETE = 1072
STATES = {1: "Stopped", 2: "StartPending", 3: "StopPending", 4: "Running",
          5: "ContinuePending", 6: "PausePending", 7: "Paused"}


class ServiceManagementError(RuntimeError):
    pass


class _ServiceStatus(ctypes.Structure):
    _fields_ = [(name, wintypes.DWORD) for name in
                ("type", "state", "controls", "exit_code", "service_exit", "checkpoint", "wait_hint")]


class _ServiceConfig(ctypes.Structure):
    _fields_ = [
        ("service_type", wintypes.DWORD), ("start_type", wintypes.DWORD), ("error_control", wintypes.DWORD),
        ("command", wintypes.LPWSTR), ("load_order", wintypes.LPWSTR), ("tag", wintypes.DWORD),
        ("dependencies", wintypes.LPWSTR), ("account", wintypes.LPWSTR), ("display_name", wintypes.LPWSTR),
    ]


@dataclass(frozen=True)
class ServiceInfo:
    state: str
    own: bool = True
    account: str = ""
    automatic: bool = False
    interval: int = 30
    web: bool = False


def is_admin():
    return os.name == "nt" and bool(ctypes.windll.shell32.IsUserAnAdmin())


def program_command(*arguments):
    """Command line (list) of this program: the EXE, or the script with the windowless Python."""
    if FROZEN:
        return [str(Path(sys.executable).resolve()), *map(str, arguments)]
    python = Path(sys.executable)
    windowless = python.with_name("pythonw.exe")
    script = Path(__file__).resolve().with_name("app.py")
    return [str(windowless if windowless.exists() else python), str(script), *map(str, arguments)]


def service_arguments(data, minutes, web):
    if not 1 <= minutes <= 1440:
        raise ValueError("Der Abstand muss 1 bis 1440 Minuten betragen.")
    command = program_command("--run", "service", "--data", Path(data).resolve(), "--interval", minutes)
    return command + (["--web"] if web else [])


def launch_elevated(argument="--manage-service"):
    """Open the service management (or restart the service) in a new process with administrator approval (the Windows consent window)."""
    shell = ctypes.WinDLL("shell32", use_last_error=True)
    shell.ShellExecuteW.argtypes = (wintypes.HWND, wintypes.LPCWSTR, wintypes.LPCWSTR,
                                    wintypes.LPCWSTR, wintypes.LPCWSTR, ctypes.c_int)
    shell.ShellExecuteW.restype = wintypes.HINSTANCE
    parts = program_command(argument)
    result = shell.ShellExecuteW(None, "runas", parts[0], subprocess.list2cmdline(parts[1:]),
                                 str(Path(parts[0]).parent), 1)
    if (result or 0) <= 32:
        raise ctypes.WinError(ctypes.get_last_error() or result or 5)


@lru_cache(maxsize=1)
def _api():
    if os.name != "nt":
        raise ServiceManagementError("Die Dienstverwaltung benötigt Windows.")
    api = ctypes.WinDLL("advapi32", use_last_error=True)
    handle, text, dword, boolean = wintypes.HANDLE, wintypes.LPCWSTR, wintypes.DWORD, wintypes.BOOL
    functions = (
        ("OpenSCManagerW", handle, (text, text, dword)),
        ("OpenServiceW", handle, (handle, text, dword)),
        ("CreateServiceW", handle, (
            handle, text, text, dword, dword, dword, dword, text, text, ctypes.POINTER(dword),
            text, text, text,
        )),
        ("CloseServiceHandle", boolean, (handle,)),
        ("QueryServiceStatus", boolean, (handle, ctypes.POINTER(_ServiceStatus))),
        ("QueryServiceConfigW", boolean, (
            handle, ctypes.POINTER(_ServiceConfig), dword, ctypes.POINTER(dword),
        )),
        ("ChangeServiceConfigW", boolean, (
            handle, dword, dword, dword, text, text, ctypes.POINTER(dword),
            text, text, text, text,
        )),
        ("StartServiceW", boolean, (handle, dword, ctypes.POINTER(text))),
        ("ControlService", boolean, (handle, dword, ctypes.POINTER(_ServiceStatus))),
        ("DeleteService", boolean, (handle,)),
    )
    for name, result, arguments in functions:
        function = getattr(api, name)
        function.restype = result
        function.argtypes = arguments
    return api


@contextmanager
def _manager(access):
    api = _api()
    handle = api.OpenSCManagerW(None, None, access)
    if not handle:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        yield api, handle
    finally:
        api.CloseServiceHandle(handle)


@contextmanager
def _service(access):
    with _manager(SC_MANAGER_CONNECT) as (api, manager):
        handle = api.OpenServiceW(manager, SERVICE_NAME, access | SERVICE_QUERY_CONFIG | SERVICE_QUERY_STATUS)
        if not handle:
            raise ctypes.WinError(ctypes.get_last_error())
        try:
            yield api, handle
        finally:
            api.CloseServiceHandle(handle)


def _state(api, handle):
    status = _ServiceStatus()
    if not api.QueryServiceStatus(handle, ctypes.byref(status)):
        raise ctypes.WinError(ctypes.get_last_error())
    return STATES.get(status.state, "Unknown")


def _command_arguments(command):
    if not command:
        return []
    shell = ctypes.WinDLL("shell32", use_last_error=True)
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    shell.CommandLineToArgvW.argtypes = (wintypes.LPCWSTR, ctypes.POINTER(ctypes.c_int))
    shell.CommandLineToArgvW.restype = ctypes.POINTER(wintypes.LPWSTR)
    kernel.LocalFree.argtypes = (wintypes.HLOCAL,)
    kernel.LocalFree.restype = wintypes.HLOCAL
    count = ctypes.c_int()
    argv = shell.CommandLineToArgvW(command, ctypes.byref(count))
    if not argv:
        return []
    try:
        return [argv[index] for index in range(count.value)]
    finally:
        kernel.LocalFree(ctypes.cast(argv, wintypes.HLOCAL))


def is_own(arguments):
    """Does the registered command line belong to this installation?"""
    if "--run" not in arguments or arguments[arguments.index("--run") + 1:][:1] != ["service"]:
        return False
    first = Path(arguments[0])
    mine = program_command()
    if FROZEN:
        return os.path.normcase(str(first.resolve())) == os.path.normcase(mine[0])
    return len(arguments) > 1 and os.path.normcase(arguments[1]) == os.path.normcase(mine[1])


def _info(api, handle):
    required = wintypes.DWORD()
    api.QueryServiceConfigW(handle, None, 0, ctypes.byref(required))
    if not required.value:
        raise ctypes.WinError(ctypes.get_last_error())
    buffer = ctypes.create_string_buffer(required.value)
    config = ctypes.cast(buffer, ctypes.POINTER(_ServiceConfig))
    if not api.QueryServiceConfigW(handle, config, required.value, ctypes.byref(required)):
        raise ctypes.WinError(ctypes.get_last_error())
    details = config.contents
    arguments = _command_arguments(details.command)
    own = is_own(arguments)
    try:
        interval = int(arguments[arguments.index("--interval") + 1])
    except (ValueError, IndexError):
        interval = 30
    return ServiceInfo(_state(api, handle), own, details.account or "", details.start_type == SERVICE_AUTO_START,
                       interval, "--web" in arguments)


def service_info():
    try:
        with _service(0) as (api, handle):
            return _info(api, handle)
    except OSError as error:
        if getattr(error, "winerror", None) == ERROR_SERVICE_DOES_NOT_EXIST:
            return ServiceInfo("Missing")
        if getattr(error, "winerror", None) == ERROR_SERVICE_MARKED_FOR_DELETE:
            return ServiceInfo("MarkedForDelete")
        raise


def install_service(data, account, password, minutes, *, automatic=True, web=False):
    account = account.strip()
    if not account or not password:
        raise ValueError("Für den Dienst bitte Windows-Konto und Kennwort angeben.")
    arguments = service_arguments(data, minutes, web)
    account = validate_service_logon(account, password)
    with _manager(SC_MANAGER_CREATE_SERVICE) as (api, manager):
        handle = api.CreateServiceW(
            manager, SERVICE_NAME, f"{APP_NAME} Abruf und Webzugriff", SERVICE_QUERY_STATUS,
            SERVICE_WIN32_OWN_PROCESS, SERVICE_AUTO_START if automatic else SERVICE_DEMAND_START,
            SERVICE_ERROR_NORMAL, subprocess.list2cmdline(arguments), None, None, None, account, password,
        )
        if not handle:
            raise ctypes.WinError(ctypes.get_last_error())
        api.CloseServiceHandle(handle)


def _require_owned(api, handle):
    if not _info(api, handle).own:
        raise ServiceManagementError("Der registrierte Dienst gehört zu einer anderen Installation.")


def change_service_account(account, password, *, progress=None):
    account = validate_service_logon(account, password)
    with _service(SERVICE_CHANGE_CONFIG) as (api, handle):
        _require_owned(api, handle)
        running = _state(api, handle) in {"Running", "Paused"}
        if not api.ChangeServiceConfigW(handle, SERVICE_NO_CHANGE, SERVICE_NO_CHANGE, SERVICE_NO_CHANGE,
                                        None, None, None, None, account, password, None):
            raise ctypes.WinError(ctypes.get_last_error())
    if running:
        restart_service(progress=progress)


def update_service(data, minutes, *, automatic=True, web=False, progress=None):
    arguments = service_arguments(data, minutes, web)
    with _service(SERVICE_CHANGE_CONFIG) as (api, handle):
        _require_owned(api, handle)
        running = _state(api, handle) in {"Running", "Paused"}
        if not api.ChangeServiceConfigW(handle, SERVICE_NO_CHANGE, SERVICE_AUTO_START if automatic else SERVICE_DEMAND_START,
                                        SERVICE_NO_CHANGE, subprocess.list2cmdline(arguments), None, None, None,
                                        None, None, None):
            raise ctypes.WinError(ctypes.get_last_error())
    if running:
        restart_service(progress=progress)
    return running


def _request_stop(api, handle):
    state = _state(api, handle)
    if state in {"Stopped", "StopPending"}:
        return
    if state not in {"Running", "Paused"}:
        raise ServiceManagementError("Der Dienst wechselt gerade seinen Status. Bitte erneut prüfen.")
    if not api.ControlService(handle, SERVICE_CONTROL_STOP, ctypes.byref(_ServiceStatus())):
        raise ctypes.WinError(ctypes.get_last_error())


def _start(api, handle):
    if not api.StartServiceW(handle, 0, None):
        error = ctypes.get_last_error()
        if error == 1069:
            raise ServiceManagementError("Windows hat die Dienstanmeldung abgelehnt. "
                                         "Prüfe Kennwort und Anmelderecht („Dienstkonto speichern“).")
        raise ctypes.WinError(error)


def start_service():
    with _service(SERVICE_START) as (api, handle):
        _require_owned(api, handle)
        _start(api, handle)


def stop_service():
    with _service(SERVICE_STOP) as (api, handle):
        _require_owned(api, handle)
        _request_stop(api, handle)


def restart_service(*, progress=None):
    progress = progress or (lambda _message: None)
    with _service(SERVICE_START | SERVICE_STOP) as (api, handle):
        _require_owned(api, handle)
        if _state(api, handle) not in {"Running", "Paused"}:
            return False
        progress("Dienst wird beendet …")
        _request_stop(api, handle)
        deadline = monotonic() + 120
        while _state(api, handle) != "Stopped":
            if monotonic() >= deadline:
                raise ServiceManagementError("Der Dienst lässt sich nicht beenden; bitte später erneut versuchen.")
            sleep(0.5)
        progress("Dienst wird gestartet …")
        _start(api, handle)
    return True


def uninstall_service():
    with _service(SERVICE_STOP | DELETE) as (api, handle):
        _require_owned(api, handle)
        _request_stop(api, handle)
        deadline = monotonic() + 120
        while _state(api, handle) != "Stopped":
            if monotonic() >= deadline:
                raise ServiceManagementError("Der Dienst wird noch beendet. Bitte danach erneut deinstallieren.")
            sleep(0.25)
        if not api.DeleteService(handle):
            raise ctypes.WinError(ctypes.get_last_error())
