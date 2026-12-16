import type { CSSProperties } from "react";

const page: CSSProperties = {
  minHeight: "100dvh",
  background: "oklch(0.12 0.012 270)",
  color: "var(--foreground)",
  fontFamily: "var(--font-sans)",
  padding: "32px 20px 60px",
  display: "flex",
  justifyContent: "center",
};

const card: CSSProperties = {
  width: "100%",
  maxWidth: 640,
  background: "oklch(0.16 0.012 270 / .85)",
  border: "1px solid oklch(0.5 0.12 270 / .15)",
  borderRadius: 24,
  padding: "32px 28px",
};

const h1: CSSProperties = { margin: "0 0 4px", fontSize: 26, fontWeight: 800, letterSpacing: "-0.02em" };
const h2: CSSProperties = { margin: "24px 0 6px", fontSize: 16, fontWeight: 700, color: "#C4B5FD" };
const p: CSSProperties = { margin: "0 0 10px", fontSize: 13.5, lineHeight: 1.6, color: "var(--muted-foreground)" };
const meta: CSSProperties = { margin: "0 0 8px", fontSize: 12, color: "#9e96b5" };

export default function TermosPage() {
  return (
    <div style={page}>
      <div style={card}>
        <h1 style={h1}>Termos de Uso</h1>
        <p style={meta}>Última atualização: dezembro de 2026</p>

        <h2 style={h2}>1. O que é a Maya</h2>
        <p style={p}>
          A Maya é uma companheira digital de bem-estar e crescimento pessoal. Ela acompanha seus
          hábitos, rotinas e reflexões para ajudar você a evoluir no seu ritmo. A Maya não substitui
          acompanhamento médico ou psicológico e não oferece diagnóstico.
        </p>

        <h2 style={h2}>2. Assinatura e cobrança</h2>
        <p style={p}>
          Você tem 7 dias grátis para experimentar. Ao se cadastrar, seu cartão é validado com
          segurança (via Stripe), mas a cobrança só acontece depois do período de teste. A assinatura
          renova automaticamente no plano escolhido (mensal ou anual).
        </p>

        <h2 style={h2}>3. Cancelamento</h2>
        <p style={p}>
          Você pode cancelar a qualquer momento pelo próprio app, em Perfil → Gerenciar assinatura.
          Não há multa nem fidelidade.
        </p>

        <h2 style={h2}>4. Uso responsável</h2>
        <p style={p}>
          O conteúdo é informativo e voltado ao bem-estar. Em caso de urgência ou questões de saúde,
          procure um profissional qualificado.
        </p>

        <h2 style={h2}>5. Contato</h2>
        <p style={p}>Dúvidas? Fale com a gente em agenciaoryen@gmail.com.</p>
      </div>
    </div>
  );
}
