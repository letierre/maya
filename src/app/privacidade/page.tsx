import Link from "next/link";
import type { CSSProperties } from "react";

const page: CSSProperties = {
  height: "100dvh",
  overflowY: "auto",
  background: "oklch(0.12 0.012 270)",
  color: "var(--foreground)",
  fontFamily: "var(--font-sans)",
  padding: "24px 20px 60px",
};

const card: CSSProperties = {
  width: "100%",
  maxWidth: 640,
  margin: "0 auto",
  background: "oklch(0.16 0.012 270 / .85)",
  border: "1px solid oklch(0.5 0.12 270 / .15)",
  borderRadius: 24,
  padding: "32px 28px",
};

const back: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  color: "#A78BFA",
  fontSize: 14,
  fontWeight: 700,
  textDecoration: "none",
  marginBottom: 16,
};

const h1: CSSProperties = { margin: "0 0 4px", fontSize: 26, fontWeight: 800, letterSpacing: "-0.02em" };
const h2: CSSProperties = { margin: "24px 0 6px", fontSize: 16, fontWeight: 700, color: "#C4B5FD" };
const p: CSSProperties = { margin: "0 0 10px", fontSize: 13.5, lineHeight: 1.6, color: "var(--muted-foreground)" };
const meta: CSSProperties = { margin: "0 0 8px", fontSize: 12, color: "#9e96b5" };

export default function PrivacidadePage() {
  return (
    <div style={page}>
      <div style={card}>
        <Link href="/cadastro" style={back}>← Voltar</Link>
        <h1 style={h1}>Política de Privacidade</h1>
        <p style={meta}>Última atualização: dezembro de 2026</p>

        <h2 style={h2}>1. Dados que coletamos</h2>
        <p style={p}>
          Nome, e-mail, dados de uso do app (hábitos, rotinas e check-ins) e informações de pagamento.
          Os números do cartão são processados com segurança pela Stripe — não os armazenamos.
        </p>

        <h2 style={h2}>2. Como usamos</h2>
        <p style={p}>
          Para personalizar sua experiência, processar a assinatura, enviar lembretes e melhorar o
          produto.
        </p>

        <h2 style={h2}>3. Compartilhamento</h2>
        <p style={p}>
          Trabalhamos com Stripe (pagamentos), Supabase (infraestrutura) e Oryen Systems (atendimento).
          Não vendemos seus dados a terceiros.
        </p>

        <h2 style={h2}>4. Seus direitos (LGPD)</h2>
        <p style={p}>
          Você pode solicitar acesso, correção ou exclusão dos seus dados a qualquer momento, pelo
          e-mail de suporte.
        </p>

        <h2 style={h2}>5. Contato</h2>
        <p style={p}>agenciaoryen@gmail.com</p>
      </div>
    </div>
  );
}
