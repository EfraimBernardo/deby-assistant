# Plano de Implementação — D.E.B.Y. (Deby)

> **Projeto:** D.E.B.Y. — Assistente Pessoal Inteligente Local, Gratuita e Modular  
> **Diretório Raiz:** `deby-assistant/`  
> **Stack:** Python 3.11+ (FastAPI, Uvicorn, WebSockets, SQLAlchemy, psycopg, google-genai, edge-tts, psutil, duckduckgo-search) + PostgreSQL + React/TypeScript/Vite/Tailwind CSS.

---

## 1. Visão Geral da Arquitetura

A **D.E.B.Y.** segue uma arquitetura desacoplada orientada a eventos em tempo real entre um **HUD Tático Web** (React + Web Audio API + Web Speech API) e um **Núcleo Autônomo Local** (FastAPI + IA + TTS + Ferramentas de Sistema + PostgreSQL).

### Princípios Arquiteturais
1. **Desacoplamento de Cérebro (AI Provider Pattern):** Uma interface abstrata (`AIProvider`) isola o núcleo da aplicação do provedor de LLM, permitindo alternar entre **Gemini (`gemini-2.5-flash`)** e **Ollama (offline)** via variável de ambiente `AI_PROVIDER`.
2. **Permissão Única de Microfone (Single-Stream Audio Pipeline):** O navegador solicita `getUserMedia` uma única vez, compartilhando o `MediaStream` entre o `AnalyserNode` (detector de dupla palma + visualizador de frequências do DEBY CORE) e o pipeline contínuo da `SpeechRecognition` (`pt-BR`), evitando conflitos de hardware/permissão.
3. **Persistência e Auditoria em PostgreSQL:** Conversas, memórias factuais (`UPSERT`), tarefas e logs de execução de ferramentas (`tool_logs`) são persistidos automaticamente no PostgreSQL, com criação automática de tabelas e índices na inicialização.
4. **Resiliência (Graceful Degradation):** Falhas de conexão com o PostgreSQL, ausência/erro de `GEMINI_API_KEY` ou indisponibilidade do Ollama ou TTS não derrubam o servidor nem a interface; erros estruturados são propagados para a barra de alertas do HUD.

---

## 2. Árvore de Diretórios

```text
deby-assistant/
├── implementation_plan.md              # Este plano arquitetural
├── README.md                           # Guia completo de instalação, PostgreSQL e execução
├── .env.example                        # Modelo de variáveis de ambiente
├── .gitignore                          # Exclusões (.env, venv, node_modules, dist, caches)
├── start.sh                            # Script unificado Linux/macOS (Backend + Frontend)
├── start.bat                           # Script unificado Windows (Backend + Frontend)
│
├── backend/
│   ├── requirements.txt                # Dependências Python enxutas e pinadas
│   ├── main.py                         # Aplicação FastAPI, lifespan, REST endpoints e WebSocket /ws
│   ├── config.py                       # Configurações tipadas via variáveis de ambiente (.env)
│   │
│   ├── database/
│   │   ├── __init__.py
│   │   ├── connection.py               # Engine SQLAlchemy, SessionLocal, init_db() e health check
│   │   ├── models.py                   # Modelos ORM: Conversation, Memory, Task, ToolLog + índices
│   │   └── repository.py               # Operações CRUD/UPSERT (histórico, memórias, tarefas, logs)
│   │
│   ├── ai/
│   │   ├── __init__.py
│   │   ├── base.py                     # Interface abstrata AIProvider e tipos de resposta
│   │   ├── prompts.py                  # Construtor do System Prompt da Deby (data/hora, SO, memórias, tarefas)
│   │   ├── gemini_provider.py          # Implementação google-genai (gemini-2.5-flash + Function Calling loop)
│   │   ├── ollama_provider.py          # Implementação Ollama HTTP (modo offline desacoplado)
│   │   └── factory.py                  # Fábrica de provedores via AI_PROVIDER
│   │
│   ├── tools/
│   │   ├── __init__.py
│   │   ├── system_tools.py             # 6 ferramentas nativas de sistema e memória
│   │   └── registry.py                 # Registro de schemas, despacho e auditoria em tool_logs
│   │
│   ├── voice/
│   │   ├── __init__.py
│   │   └── tts_service.py              # Síntese neural edge-tts (pt-BR-FranciscaNeural) assíncrona em base64
│   │
│   └── tests/
│       └── test_api.py                 # Testes automatizados de endpoints REST, tools e WebSocket
│
└── frontend/
    ├── package.json
    ├── tsconfig.json
    ├── tsconfig.node.json
    ├── vite.config.ts                  # Proxy /api e /ws para FastAPI (localhost:8000)
    ├── tailwind.config.js              # Paleta HUD (#0A0E17, #00F0FF, âmbar/dourado)
    ├── postcss.config.js
    ├── index.html
    └── src/
        ├── main.tsx
        ├── index.css
        ├── App.tsx                     # Orquestrador principal do HUD, estados e conexões
        ├── types/
        │   └── deby.ts                 # Tipos TypeScript (estados, mensagens, telemetria, logs, tarefas)
        ├── audio/
        │   ├── soundEffects.ts         # Tons sintéticos futuristas via Web Audio API (beep/ativação/alerta)
        │   ├── clapDetector.ts         # Detector de dupla palma (transiente <150ms, intervalo 150-700ms)
        │   └── speechEngine.ts         # Reconhecimento pt-BR contínuo (Wake Word "Deby" + captura de comando)
        ├── services/
        │   └── api.ts                  # Cliente REST + WebSocket com reconexão automática
        └── components/
            ├── DebyCore.tsx            # Visualizador circular Canvas/SVG reativo ao áudio e estado
            ├── TriggerBadges.tsx       # Badges de Wake Word e Sensor de Palmas + feedback visual
            ├── TelemetryPanel.tsx      # CPU/RAM/Disco/Bateria, slider de sensibilidade, tool_logs e tarefas
            ├── ChatTerminal.tsx        # Terminal de conversa, input de texto e controle Silenciar Voz
            └── StatusAlertBar.tsx      # Alertas não-bloqueantes (DB, API Key, Ollama, Microfone)
```

---

## 3. Fluxo de Dados (Data Flow)

### 3.1 Fluxo de Ativação por Voz ou Dupla Palma
```text
[Microfone (1 única permissão)]
       │
       ├──► [Web Audio API: AnalyserNode]
       │          ├──► DebyCore (espectro de frequências em tempo real)
       │          └──► ClapDetector (piso adaptativo + filtro de transiente < 150ms)
       │                     └──► 2 palmas (150ms..700ms) ──┐
       │                                                  ▼
       └──► [Web Speech API (pt-BR contínuo)] ──► Wake Word ("Deby", "Debi", "Debbie", "Hey Deby")
                                                          │
                                                          ▼
                                             [Beep Futurista + Estado: LISTENING]
                                                          │
                                                          ▼
                                             [Captura da Fala do Comando do Usuário]
                                                          │
                                                          ▼
                                             [Envio via WebSocket: { type: "user_message", text }]
```

### 3.2 Fluxo de Processamento no Backend (IA + Ferramentas + PostgreSQL + Voz)
```text
[WebSocket /ws recebe user_message]
       │
       ├──► 1. Atualiza estado do cliente: "processing"
       ├──► 2. Persiste mensagem do usuário em `conversations` (PostgreSQL)
       ├──► 3. Monta contexto dinâmico (`prompts.py`):
       │         - Data/hora atual + SO
       │         - Memórias ativas (`memories`)
       │         - Tarefas pendentes (`tasks`)
       │         - Histórico recente (`conversations`)
       ├──► 4. Chama `AIProvider` (`GeminiProvider` ou `OllamaProvider`):
       │         └── Loop de Function Calling:
       │               - LLM solicita ferramenta (ex: `get_system_status`, `remember_fact`, etc.)
       │               - `ToolRegistry` executa em `tools/system_tools.py`
       │               - Registra execução em `tool_logs` (PostgreSQL)
       │               - Emite evento WS `tool_executed` para o painel de telemetria
       │               - Devolve resultado ao LLM até obter resposta final em texto
       ├──► 5. Persiste resposta da Deby em `conversations`
       ├──► 6. Envia texto imediato via WS (`assistant_message`)
       └──► 7. Se voz não estiver silenciada:
                 - `edge-tts` (`pt-BR-FranciscaNeural`) sintetiza áudio MP3 em memória
                 - Envia via WS (`assistant_audio` base64)
                 - Frontend muda para estado `speaking`, reproduz áudio sincronizado no DEBY CORE e retorna para `standby`
```

### 3.3 Fluxo de Telemetria em Tempo Real
```text
[Background Task / WebSocket Push (a cada 3s) + REST /api/telemetry]
       │
       ├──► `psutil` coleta CPU %, RAM %, Disco %, Bateria %
       ├──► Consulta PostgreSQL: últimas `tool_logs` + `tasks` ativas + status de saúde
       └──► Envia payload `telemetry_update` ao HUD ──► Atualiza TelemetryPanel sem recarregar página
```

---

## 4. Modelagem do Banco de Dados (PostgreSQL)

1. **`conversations`**
   - `id` (`SERIAL PRIMARY KEY`)
   - `role` (`VARCHAR(20)` — `'user' | 'assistant' | 'system'`)
   - `content` (`TEXT NOT NULL`)
   - `created_at` (`TIMESTAMPTZ DEFAULT NOW()`, indexado)
2. **`memories`**
   - `id` (`SERIAL PRIMARY KEY`)
   - `fact_key` (`VARCHAR(120) UNIQUE NOT NULL`, indexado)
   - `fact_value` (`TEXT NOT NULL`)
   - `updated_at` (`TIMESTAMPTZ DEFAULT NOW()`)
3. **`tasks`**
   - `id` (`SERIAL PRIMARY KEY`)
   - `title` (`VARCHAR(255) NOT NULL`)
   - `status` (`VARCHAR(20) DEFAULT 'pending'`, indexado — `'pending' | 'completed'`)
   - `created_at` (`TIMESTAMPTZ DEFAULT NOW()`)
   - `completed_at` (`TIMESTAMPTZ NULL`)
4. **`tool_logs`**
   - `id` (`SERIAL PRIMARY KEY`)
   - `tool_name` (`VARCHAR(100) NOT NULL`, indexado)
   - `arguments_json` (`TEXT NOT NULL`)
   - `result_summary` (`TEXT NOT NULL`)
   - `created_at` (`TIMESTAMPTZ DEFAULT NOW()`, indexado)

---

## 5. Plano de Implementação por Etapas

- **Etapa 1 — Estrutura Base, Configuração e Banco PostgreSQL:** `.env.example`, `requirements.txt`, `config.py`, `database/connection.py`, `database/models.py`, `database/repository.py`.
- **Etapa 2 — Ferramentas do Sistema, Cérebro IA e Voz:** `tools/system_tools.py`, `tools/registry.py`, `ai/base.py`, `ai/prompts.py`, `ai/gemini_provider.py`, `ai/ollama_provider.py`, `ai/factory.py`, `voice/tts_service.py`.
- **Etapa 3 — Servidor FastAPI & WebSockets:** `main.py` com endpoints REST (`/api/health`, `/api/telemetry`, `/api/history`, `/api/tasks`, `/api/memories`) e canal bidirecional `/ws`.
- **Etapa 4 — Frontend HUD Tático (React + TypeScript + Tailwind):** módulos de áudio (`clapDetector.ts`, `speechEngine.ts`, `soundEffects.ts`), cliente `api.ts`, e componentes HUD (`DebyCore.tsx`, `TriggerBadges.tsx`, `TelemetryPanel.tsx`, `ChatTerminal.tsx`, `StatusAlertBar.tsx`).
- **Etapa 5 — Documentação, Scripts de Inicialização e Validação:** `README.md`, `start.sh`, `start.bat`, instalação de dependências, checagem de sintaxe/tipagem (`tsc`, `vite build`, `pytest`) e teste real dos endpoints principais.
