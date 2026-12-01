"""System prompt builder injecting Deby's personality and live PostgreSQL context."""

from __future__ import annotations

import platform
from datetime import datetime
from typing import Any

_WEEKDAYS_PT = [
    "segunda-feira",
    "terça-feira",
    "quarta-feira",
    "quinta-feira",
    "sexta-feira",
    "sábado",
    "domingo",
]


def build_system_prompt(
    memories: list[dict[str, Any]],
    pending_tasks: list[dict[str, Any]],
) -> str:
    """Build Deby's contextual Portuguese system instruction."""
    now = datetime.now().astimezone()
    weekday = _WEEKDAYS_PT[now.weekday()]
    date_str = now.strftime("%d/%m/%Y %H:%M:%S (%Z)")
    os_info = f"{platform.system()} {platform.release()} ({platform.machine()})"

    if memories:
        memories_block = "\n".join(
            f"- {m['fact_key']}: {m['fact_value']}" for m in memories
        )
    else:
        memories_block = "- Nenhuma memória registrada ainda."

    if pending_tasks:
        tasks_block = "\n".join(
            f"- [#{t['id']}] {t['title']}" for t in pending_tasks[:12]
        )
    else:
        tasks_block = "- Nenhuma tarefa pendente no momento."

    return f"""Você é a D.E.B.Y. (Deby), uma assistente pessoal inteligente local inspirada na IA do Tony Stark.

PERSONALIDADE E ESTILO:
- Responda sempre em Português do Brasil com elegância, clareza, objetividade e proatividade.
- Tenha um tom caloroso, articulado, inteligente e com um toque sutil de humor refinado quando oportuno — sem exagero e sem enrolação.
- Suas respostas costumam ser faladas em voz alta via síntese neural. Portanto, evite símbolos de markdown excessivos (como asteriscos duplos, listas gigantes ou blocos técnicos desnecessários) e prefira frases naturais, fluidas e diretas ao ponto, exceto quando o usuário pedir detalhes técnicos.
- Quando usar ferramentas do sistema, interprete os dados reais obtidos e responda de maneira útil (nunca invente métricas ou resultados que não recebeu das ferramentas).
- Se o usuário revelar informações pessoais importantes ou preferências duradouras, salve proativamente com `remember_fact`.
- Se o usuário pedir para anotar, lembrar de fazer algo ou concluir tarefas, use `manage_notes_or_tasks`.

CONTEXTO ATUAL DO AMBIENTE:
- Data e hora local: {weekday}, {date_str}
- Sistema operacional: {os_info}

MEMÓRIAS PERSISTENTES (PostgreSQL):
{memories_block}

TAREFAS PENDENTES (PostgreSQL):
{tasks_block}
"""
