# D.E.B.Y. (Deby) — Assistente Pessoal Inteligente Local

Assistente pessoal modular inspirada na IA do Tony Stark, 100% gratuita e executada localmente com **FastAPI**, **WebSockets**, **Google Gemini (`gemini-2.5-flash`)** ou **Ollama (offline)**, **edge-tts (`pt-BR-FranciscaNeural`)**, memória persistente em **PostgreSQL** e interface **HUD Tático** em **React + TypeScript + Tailwind CSS**.

---

## Recursos Principais

- **Ativação Dupla com Permissão Única de Microfone:**
  - **Wake Word (`pt-BR`):** Reconhecimento contínuo de `"Deby"`, `"Debi"`, `"Debbie"` ou `"Hey Deby"` via Web Speech API.
  - **Sensor de Dupla Palma:** Algoritmo via Web Audio API (`AnalyserNode`) com filtro adaptativo de ruído contínuo, duração de transiente `< 150ms` e intervalo entre palmas de `150ms` a `700ms`, com slider de calibração na interface.
- **Voz Neural (`edge-tts`):** Síntese em `pt-BR-FranciscaNeural` enviada via WebSocket em base64 para reprodução imediata sincronizada ao visualizador central **DEBY CORE**.
- **Memória Persistente em PostgreSQL:** Criação automática de tabelas (`conversations`, `memories`, `tasks`, `tool_logs`) e índices na inicialização do servidor.
- **Ferramentas Reais do Sistema (Function Calling):**
  - `get_system_status()` — CPU, RAM, disco e bateria em tempo real (`psutil`).
  - `open_application(app_name)` — Abre VS Code, navegador, terminal, arquivos ou calculadora (Linux/Windows).
  - `search_web(query)` — Pesquisa rápida via DuckDuckGo.
  - `manage_notes_or_tasks(action, content)` — Cria, lista e conclui tarefas no PostgreSQL.
  - `remember_fact(key, value)` — Salva/atualiza (`UPSERT`) memórias persistentes no PostgreSQL.
  - `control_media_or_volume(command)` — Controla volume e mídia do sistema.

---

## Pré-requisitos

- **Python 3.11+**
- **Node.js 18+** e **npm**
- **PostgreSQL 14+**
- **Chave da API Google Gemini** (gratuita em [Google AI Studio](https://aistudio.google.com/apikey)) ou **Ollama** instalado localmente para modo offline.
- Navegador baseado em Chromium (Chrome/Edge) recomendado para suporte completo à `SpeechRecognition`.

---

## 1. Configurar o Banco de Dados PostgreSQL (`deby_db`)

### Linux
```bash
sudo systemctl start postgresql
sudo -u postgres psql -c "CREATE USER usuario WITH PASSWORD 'senha';"
sudo -u postgres psql -c "CREATE DATABASE deby_db OWNER usuario;"
sudo -u postgres psql -c "GRANT ALL PRIVILEGES ON DATABASE deby_db TO usuario;"
```

### Windows (pgAdmin ou SQL Shell `psql`)
```sql
CREATE USER usuario WITH PASSWORD 'senha';
CREATE DATABASE deby_db OWNER usuario;
GRANT ALL PRIVILEGES ON DATABASE deby_db TO usuario;
```

> As tabelas `conversations`, `memories`, `tasks` e `tool_logs` (e seus índices) são criadas automaticamente quando o backend iniciar.

---

## 2. Configurar Variáveis de Ambiente

Na raiz de `deby-assistant/`, copie `.env.example` para `.env`:

```bash
cp .env.example .env
```

Edite `.env`:
```env
AI_PROVIDER=gemini
GEMINI_API_KEY=sua_chave_real_aqui
GEMINI_MODEL=gemini-3.8-flash

VOICE_NAME=pt-BR-FranciscaNeural
DATABASE_URL=postgresql://usuario:senha@localhost:5432/deby_db
```

### Alternar para Ollama (Modo 100% Offline)
1. Instale o Ollama e baixe um modelo compatível com ferramentas (ex: `ollama pull llama3.1`).
2. No `.env`, ajuste:
```env
AI_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3.1
```

---

## 3. Instalação das Dependências

### Backend (Python)
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate   # No Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

### Frontend (React + Vite)
```bash
cd frontend
npm install
```

---

## 4. Executar o Projeto (Comando Único)

Na raiz `deby-assistant/`:

### Linux / macOS
```bash
chmod +x start.sh
./start.sh
```

### Windows
```bat
start.bat
```

Acesse o HUD em: **http://localhost:5173**  
A API FastAPI e o WebSocket ficam ativos em: **http://localhost:8000**

---

## 5. Testes Automatizados (Backend)

```bash
cd backend
.venv/bin/pytest -v
```
