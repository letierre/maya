import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { ServiceWorkerInit } from "@/components/ServiceWorkerInit";
import { PageViewTracker } from "@/components/PageViewTracker";
import { PwaInstallTracker } from "@/components/PwaInstallTracker";
import { MetaPixel } from "@/components/MetaPixel";
import { VersionGuard } from "@/components/VersionGuard";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Maya",
  description:
    "Sua IA pessoal que conecta sono, humor, hábitos, metas e dinheiro para mostrar o que você sozinho não enxerga.",
  manifest: "/manifest.json",
  icons: {
    icon: "/maya-cover.png",
    apple: "/maya-cover.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black",
    title: "Maya",
  },
};

export const viewport: Viewport = {
  // #04060a = oklch(0.12 0.012 270) = --background (cor real do fundo do app).
  // O antigo #0F0F14 destoava do fundo e criava uma faixa/emenda no topo.
  themeColor: "#04060a",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      className={`${inter.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="h-full overflow-hidden flex flex-col">
        {/* Guarda contra falha intermitente de CSS: se os <link rel="stylesheet">
            do globals.css (Tailwind + variáveis de tema em :root) não carregarem
            — falha de rede no Wi-Fi ou 404 transitório no CDN — a tela renderiza
            "pelada" (fonte serifada, cor/layout sumidos, faixa de degradê do iOS
            no topo). O browser NÃO re-tenta stylesheet que falhou, e o CSS é
            `immutable` — uma resposta vazia/corrompida fica presa no cache e um
            reload sozinho não resolve. Este script faz polling de --maya-primary
            (independe do evento `load`, que não dispara quando um pedido fica
            pendurado): em ~6s re-injeta os <link> com query de cache-busting
            (URL nova = fetch fresco) e, se ainda não aplicar, recarrega até 3x
            por sessão — o mesmo efeito de o usuário limpar o cache do app. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function () {
  var KEY = "maya_css_retries";
  var MAX = 3;
  var POLL = 400;
  var DEADLINE = 6000;
  var GRACE = 5000;
  var started = Date.now();
  var injected = false;
  var scheduled = false;

  function cssOk() {
    try {
      return !!getComputedStyle(document.documentElement).getPropertyValue("--maya-primary").trim();
    } catch (e) {
      return true;
    }
  }
  function budget() {
    try { return parseInt(sessionStorage.getItem(KEY) || "0", 10) || 0; } catch (e) { return 0; }
  }
  function setBudget(n) {
    try { sessionStorage.setItem(KEY, String(n)); } catch (e) {}
  }
  // Re-busca os stylesheets com query de cache-busting. O CSS é 'immutable':
  // se uma resposta veio vazia/corrompida com 200, ela fica presa no cache do
  // browser/CDN e um reload NÃO resolve (o link mantém a MESMA URL). Só uma
  // URL nova força o fetch fresco — o mesmo efeito de limpar o cache do app.
  function reinject() {
    if (injected) return;
    injected = true;
    var links = document.querySelectorAll('link[rel="stylesheet"]');
    for (var i = 0; i < links.length; i++) {
      var href = links[i].getAttribute("href");
      if (!href || href.indexOf("cssfresh=") >= 0) continue;
      var clone = document.createElement("link");
      clone.rel = "stylesheet";
      clone.href = href + (href.indexOf("?") >= 0 ? "&" : "?") + "cssfresh=" + Date.now();
      links[i].parentNode.insertBefore(clone, links[i].nextSibling);
    }
  }
  function reload() {
    if (scheduled) return;
    var n = budget();
    if (n >= MAX) return;
    scheduled = true;
    setBudget(n + 1);
    var sep = location.search ? "&" : "?";
    location.replace(location.pathname + location.search + sep + "cssretry=" + (n + 1) + "&t=" + Date.now());
  }
  function tick() {
    if (cssOk()) { setBudget(0); return; }
    var elapsed = Date.now() - started;
    // 1º tenta re-injetar o CSS (cache-bust); dá GRACE ms p/ ele aplicar.
    if (elapsed >= DEADLINE && !injected) reinject();
    // Se ainda assim não aplicou, recarrega (até MAX por sessão).
    if (elapsed >= DEADLINE + GRACE) { reload(); return; }
    setTimeout(tick, POLL);
  }
  tick();
})();`,
          }}
        />
        {/* iOS 26+ desenha um blur/degradê no topo do PWA instalado quando não
            consegue amostrar uma cor sólida no topo da página. Esta faixa fixa,
            na cor do fundo (--background), dá ao iOS uma cor chapada para a
            status bar e remove o degrade. Precisa ser um <div> real (não
            ::before/::after), opaco e encostado no topo. */}
        <div
          aria-hidden
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            height: 6,
            background: "var(--background)",
            pointerEvents: "none",
            zIndex: 0,
          }}
        />
        <ServiceWorkerInit />
        <VersionGuard />
        <PageViewTracker />
        <PwaInstallTracker />
        <MetaPixel />
        <div className="app-frame">{children}</div>
        <Toaster richColors position="top-center" closeButton={false} duration={4000} />
      </body>
    </html>
  );
}
