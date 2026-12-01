"""Implementation of the 6 core native tools executable by D.E.B.Y."""

from __future__ import annotations

import json
import logging
import platform
import shutil
import subprocess
import time
from typing import Any

import psutil

from database.repository import DebyRepository

logger = logging.getLogger("deby.tools")

_APP_MAP_LINUX: dict[str, list[str]] = {
    "vscode": ["code"],
    "code": ["code"],
    "vs code": ["code"],
    "navegador": ["google-chrome", "chromium", "firefox", "brave-browser", "xdg-open"],
    "browser": ["google-chrome", "chromium", "firefox", "brave-browser", "xdg-open"],
    "chrome": ["google-chrome", "chromium"],
    "firefox": ["firefox"],
    "terminal": ["gnome-terminal", "konsole", "xfce4-terminal", "kitty", "alacritty", "xterm"],
    "explorador": ["nautilus", "dolphin", "thunar", "nemo", "pcmanfm", "xdg-open"],
    "arquivos": ["nautilus", "dolphin", "thunar", "nemo", "pcmanfm", "xdg-open"],
    "files": ["nautilus", "dolphin", "thunar", "nemo", "pcmanfm", "xdg-open"],
    "calculadora": ["gnome-calculator", "kcalc", "galculator", "xcalc"],
    "calculator": ["gnome-calculator", "kcalc", "galculator", "xcalc"],
}

_APP_MAP_WINDOWS: dict[str, list[str]] = {
    "vscode": ["code"],
    "code": ["code"],
    "vs code": ["code"],
    "navegador": ["msedge", "chrome", "firefox"],
    "browser": ["msedge", "chrome", "firefox"],
    "chrome": ["chrome"],
    "firefox": ["firefox"],
    "terminal": ["wt", "powershell", "cmd"],
    "explorador": ["explorer"],
    "arquivos": ["explorer"],
    "files": ["explorer"],
    "calculadora": ["calc"],
    "calculator": ["calc"],
}


def get_system_status() -> dict[str, Any]:
    """Return real-time CPU, RAM, battery, and disk metrics using psutil."""
    cpu_percent = psutil.cpu_percent(interval=0.05)
    mem = psutil.virtual_memory()
    disk = psutil.disk_usage("/")
    battery = psutil.sensors_battery()
    boot_seconds = int(time.time() - psutil.boot_time())

    battery_info: dict[str, Any] | None = None
    if battery is not None:
        battery_info = {
            "percent": round(battery.percent, 1),
            "power_plugged": bool(battery.power_plugged),
        }

    return {
        "os": f"{platform.system()} {platform.release()}",
        "cpu_percent": round(cpu_percent, 1),
        "cpu_cores": psutil.cpu_count(logical=True) or 1,
        "ram_percent": round(mem.percent, 1),
        "ram_used_gb": round(mem.used / (1024**3), 2),
        "ram_total_gb": round(mem.total / (1024**3), 2),
        "disk_percent": round(disk.percent, 1),
        "disk_free_gb": round(disk.free / (1024**3), 2),
        "disk_total_gb": round(disk.total / (1024**3), 2),
        "battery": battery_info,
        "uptime_minutes": max(1, boot_seconds // 60),
    }


def open_application(app_name: str) -> str:
    """Launch common local applications on Linux or Windows safely."""
    clean = app_name.strip().lower()
    if not clean:
        return "Nome do aplicativo não informado."

    system = platform.system()
    app_map = _APP_MAP_WINDOWS if system == "Windows" else _APP_MAP_LINUX

    candidates: list[str] | None = None
    for key, cmds in app_map.items():
        if key == clean or key in clean:
            candidates = cmds
            break

    if candidates is None:
        candidates = [clean.split()[0]]

    for cmd in candidates:
        executable = shutil.which(cmd)
        if not executable and system == "Windows":
            executable = cmd if cmd in {"explorer", "calc", "cmd", "powershell", "wt"} else None
        if not executable:
            continue

        args = [executable]
        if cmd == "xdg-open":
            args.append("https://www.google.com" if "navegador" in clean or "browser" in clean else ".")

        try:
            kwargs: dict[str, Any] = {
                "stdout": subprocess.DEVNULL,
                "stderr": subprocess.DEVNULL,
                "stdin": subprocess.DEVNULL,
            }
            if system == "Windows":
                kwargs["creationflags"] = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
            else:
                kwargs["start_new_session"] = True
            subprocess.Popen(args, **kwargs)
            return f"Aplicativo '{app_name}' iniciado usando '{cmd}'."
        except Exception as exc:
            logger.warning("Falha ao abrir %s: %s", cmd, exc)
            return f"Falha ao abrir '{app_name}' ({cmd}): {exc}"

    return (
        f"Não encontrei o executável para '{app_name}' neste sistema ({system}). "
        f"Candidatos verificados: {', '.join(candidates)}."
    )


def search_web(query: str) -> str:
    """Perform a fast DuckDuckGo web search and return an objective summary."""
    clean_query = query.strip()
    if not clean_query:
        return "Consulta de pesquisa vazia."

    try:
        from duckduckgo_search import DDGS

        results: list[dict[str, Any]] = []
        with DDGS() as ddgs:
            raw = ddgs.text(clean_query, region="br-pt", max_results=4)
            results = list(raw) if raw else []

        if not results:
            return f"Nenhum resultado encontrado para '{clean_query}'."

        lines: list[str] = []
        for idx, item in enumerate(results[:4], start=1):
            title = str(item.get("title") or "Sem título").strip()
            body = str(item.get("body") or item.get("snippet") or "").strip()
            href = str(item.get("href") or "").strip()
            lines.append(f"{idx}. {title}: {body[:220]} ({href})")
        return "\n".join(lines)
    except Exception as exc:
        logger.warning("Erro na busca DuckDuckGo: %s", exc)
        return f"Não foi possível concluir a busca web no momento: {exc}"


def manage_notes_or_tasks(
    action: str, content: str = "", repository: DebyRepository | None = None
) -> str:
    """Create, list, or complete notes/tasks in PostgreSQL."""
    repo = repository or DebyRepository()
    act = action.strip().lower()

    try:
        if act in {"add", "adicionar", "create", "criar", "nova", "novo", "save", "salvar"}:
            if not content.strip():
                return "Informe o título ou conteúdo da tarefa para salvar."
            created = repo.create_task(content)
            return f"Tarefa #{created['id']} registrada: '{created['title']}'."

        if act in {"list", "listar", "show", "mostrar", "ver"}:
            tasks = repo.list_tasks(status="pending", limit=20)
            if not tasks:
                return "Nenhuma tarefa pendente encontrada."
            formatted = "; ".join(f"#{t['id']} {t['title']}" for t in tasks)
            return f"Tarefas pendentes ({len(tasks)}): {formatted}"

        if act in {"complete", "concluir", "done", "finalizar", "fechar"}:
            if not content.strip():
                return "Informe o ID ou parte do título da tarefa para concluir."
            completed = repo.complete_task(content)
            if not completed:
                return f"Nenhuma tarefa pendente encontrada para '{content}'."
            return f"Tarefa #{completed['id']} concluída: '{completed['title']}'."

        return (
            f"Ação '{action}' não reconhecida. Use 'add', 'list' ou 'complete'."
        )
    except Exception as exc:
        return f"Não foi possível acessar as tarefas no PostgreSQL: {exc}"


def remember_fact(
    key: str, value: str, repository: DebyRepository | None = None
) -> str:
    """Save or update a persistent factual memory (UPSERT) in PostgreSQL."""
    repo = repository or DebyRepository()
    if not key.strip() or not value.strip():
        return "Chave e valor são obrigatórios para salvar uma memória."
    try:
        saved = repo.upsert_memory(key, value)
        verb = "atualizada" if saved["action"] == "updated" else "salva"
        return f"Memória '{saved['fact_key']}' {verb}: {saved['fact_value']}"
    except Exception as exc:
        return f"Erro ao gravar memória no PostgreSQL: {exc}"


def control_media_or_volume(command: str) -> str:
    """Control system audio volume or media playback across Linux/Windows."""
    cmd = command.strip().lower()
    if not cmd:
        return "Comando de mídia/volume não informado."

    system = platform.system()
    normalized = _normalize_media_command(cmd)
    if normalized is None:
        return (
            f"Comando '{command}' não reconhecido. "
            "Use: aumentar, diminuir, mutar, desmutar, play_pause, next ou previous."
        )

    if system == "Linux":
        return _linux_media_control(normalized)
    if system == "Windows":
        return _windows_media_control(normalized)
    return f"Controle de mídia não suportado automaticamente em {system}."


def _normalize_media_command(cmd: str) -> str | None:
    if any(k in cmd for k in ("up", "aument", "subir", "mais")):
        return "volume_up"
    if any(k in cmd for k in ("down", "diminu", "baix", "menos")):
        return "volume_down"
    if any(k in cmd for k in ("unmute", "desmut", "ativar som")):
        return "unmute"
    if any(k in cmd for k in ("mute", "mutar", "silenc")):
        return "mute"
    if any(k in cmd for k in ("play", "pause", "paus", "tocar", "continuar")):
        return "play_pause"
    if any(k in cmd for k in ("next", "proxim", "avanç")):
        return "next"
    if any(k in cmd for k in ("prev", "anteri", "volt")):
        return "previous"
    return None


def _linux_media_control(action: str) -> str:
    if action in {"volume_up", "volume_down", "mute", "unmute"}:
        if shutil.which("pactl"):
            pactl_args = {
                "volume_up": ["pactl", "set-sink-volume", "@DEFAULT_SINK@", "+10%"],
                "volume_down": ["pactl", "set-sink-volume", "@DEFAULT_SINK@", "-10%"],
                "mute": ["pactl", "set-sink-mute", "@DEFAULT_SINK@", "1"],
                "unmute": ["pactl", "set-sink-mute", "@DEFAULT_SINK@", "0"],
            }[action]
            res = subprocess.run(pactl_args, capture_output=True, text=True, timeout=3)
            if res.returncode == 0:
                return f"Controle de áudio executado via PulseAudio/PipeWire ({action})."
        if shutil.which("amixer"):
            amixer_args = {
                "volume_up": ["amixer", "sset", "Master", "10%+"],
                "volume_down": ["amixer", "sset", "Master", "10%-"],
                "mute": ["amixer", "sset", "Master", "mute"],
                "unmute": ["amixer", "sset", "Master", "unmute"],
            }[action]
            res = subprocess.run(amixer_args, capture_output=True, text=True, timeout=3)
            if res.returncode == 0:
                return f"Controle de áudio executado via ALSA ({action})."
        return (
            f"Nenhum controlador de áudio ativo (pactl/amixer) respondeu para '{action}'."
        )

    if shutil.which("playerctl"):
        player_cmd = {
            "play_pause": "play-pause",
            "next": "next",
            "previous": "previous",
        }[action]
        res = subprocess.run(
            ["playerctl", player_cmd], capture_output=True, text=True, timeout=3
        )
        if res.returncode == 0:
            return f"Comando de mídia '{player_cmd}' enviado via playerctl."
        return f"Nenhum player de mídia ativo encontrado ({res.stderr.strip() or 'sem resposta'})."

    return "Utilitário 'playerctl' não instalado para controlar reprodução de mídia no Linux."


def _windows_media_control(action: str) -> str:
    # Virtual key codes for Windows media/volume via PowerShell WScript.Shell / SendKeys
    key_map = {
        "volume_up": "0xAF",
        "volume_down": "0xAE",
        "mute": "0xAD",
        "unmute": "0xAD",
        "play_pause": "0xB3",
        "next": "0xB0",
        "previous": "0xB1",
    }
    vk = key_map[action]
    ps_script = (
        f"$ws = New-Object -ComObject WScript.Shell; "
        f"Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; "
        f"public class K {{ [DllImport(\"user32.dll\")] public static extern void keybd_event(byte bVk, byte bScan, int dwFlags, int dwExtraInfo); }}'; "
        f"[K]::keybd_event({vk}, 0, 0, 0); [K]::keybd_event({vk}, 0, 2, 0);"
    )
    try:
        subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_script],
            capture_output=True,
            text=True,
            timeout=5,
        )
        return f"Comando de áudio/mídia '{action}' enviado ao Windows."
    except Exception as exc:
        return f"Erro ao executar controle de mídia no Windows: {exc}"


def serialize_tool_result(result: Any) -> str:
    """Convert a tool return value into a compact string for logs and LLM responses."""
    if isinstance(result, str):
        return result
    return json.dumps(result, ensure_ascii=False)
