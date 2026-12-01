import { useEffect, useRef, useState } from 'react';
import { Send, Volume2, VolumeX, Wrench } from 'lucide-react';
import type { ChatMessage } from '../types/deby';

interface ChatTerminalProps {
  messages: ChatMessage[];
  voiceMuted: boolean;
  isProcessing: boolean;
  onToggleMute: () => void;
  onSendMessage: (text: string) => void;
}

export function ChatTerminal({
  messages,
  voiceMuted,
  isProcessing,
  onToggleMute,
  onSendMessage,
}: ChatTerminalProps) {
  const [input, setInput] = useState('');
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    setInput('');
    onSendMessage(trimmed);
  };

  return (
    <section className="flex h-[460px] max-h-[65vh] flex-col rounded-xl border border-[#00F0FF]/20 bg-[#0F1624]/80 backdrop-blur-md lg:h-full lg:max-h-none lg:min-h-[320px]">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-[#00F0FF]/15 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-[#00F0FF]" />
          <h2 className="font-mono text-xs uppercase tracking-widest text-[#00F0FF]">
            Terminal de Conversa
          </h2>
        </div>

        <button
          type="button"
          onClick={onToggleMute}
          className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-mono transition ${
            voiceMuted
              ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
              : 'border-[#00F0FF]/35 bg-[#00F0FF]/10 text-[#00F0FF] hover:bg-[#00F0FF]/20'
          }`}
        >
          {voiceMuted ? (
            <>
              <VolumeX className="h-3.5 w-3.5" />
              <span>Voz Silenciada</span>
            </>
          ) : (
            <>
              <Volume2 className="h-3.5 w-3.5" />
              <span>Silenciar Voz</span>
            </>
          )}
        </button>
      </header>

      {/* Messages */}
      <div
        ref={messagesContainerRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3"
      >
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-400">
            <p className="font-mono text-[#00F0FF]/80">
              SISTEMA D.E.B.Y. PRONTO PARA INSTRUÇÕES.
            </p>
            <p className="mt-1 max-w-md text-slate-500">
              Diga &ldquo;Deby&rdquo;, bata duas palmas ou digite um comando abaixo para começar.
            </p>
          </div>
        ) : (
          messages.map((msg, index) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={`${msg.id ?? 'local'}-${index}`}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl border px-3.5 py-2.5 text-sm leading-relaxed ${
                    isUser
                      ? 'border-[#00F0FF]/35 bg-[#00F0FF]/10 text-cyan-50'
                      : 'border-slate-700/80 bg-[#0A0E17]/90 text-slate-100'
                  }`}
                >
                  <div className="mb-1 flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-slate-400">
                    <span className={isUser ? 'text-[#00F0FF]' : 'text-amber-300'}>
                      {isUser ? 'Você' : 'D.E.B.Y.'}
                    </span>
                    {msg.created_at && (
                      <span>
                        {new Date(msg.created_at).toLocaleTimeString('pt-BR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    )}
                  </div>
                  <p className="whitespace-pre-wrap">{msg.content}</p>

                  {msg.tools_used && msg.tools_used.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5 border-t border-slate-800 pt-1.5">
                      {msg.tools_used.map((tool, tIdx) => (
                        <span
                          key={`${tool.tool_name}-${tIdx}`}
                          className="inline-flex items-center gap-1 rounded bg-[#00F0FF]/10 px-2 py-0.5 font-mono text-[10px] text-[#00F0FF]"
                        >
                          <Wrench className="h-2.5 w-2.5" />
                          {tool.tool_name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Text Fallback Input */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-[#00F0FF]/15 p-3"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Digite um comando para a Deby..."
          disabled={isProcessing}
          className="flex-1 rounded-lg border border-slate-700 bg-[#0A0E17] px-3.5 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-[#00F0FF]/60 focus:outline-none disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={isProcessing || !input.trim()}
          className="flex items-center gap-1.5 rounded-lg border border-[#00F0FF]/50 bg-[#00F0FF]/15 px-4 py-2 font-mono text-xs uppercase tracking-wider text-[#00F0FF] transition hover:bg-[#00F0FF]/25 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Send className="h-3.5 w-3.5" />
          <span>Enviar</span>
        </button>
      </form>
    </section>
  );
}
