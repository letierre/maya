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
        {/* Guarda de CSS (recuperação). O CSS do app (Tailwind + variáveis de
            :root) pode sumir de DUAS formas — e o browser não re-aplica sozinho:
            (1) na carga inicial, se o <link> falhar (Wi-Fi/CDN) ou uma resposta
            corrompida ficar presa no cache `immutable`; (2) DEPOIS da carga, por
            um bug do Turbopack/Next 16 que remove o <link> global
            (`data-precedence`) em navegação client-side — é o que deixa a tela
            "deformada" (styles inline seguem, mas classes Tailwind e variáveis
            somem: tudo empilha à esquerda, nav sem cor). Este script faz polling
            contínuo de --maya-primary: se sumir, re-adiciona os <link> do cache
            na hora; se persistir, re-busca com cache-busting; se ainda persistir,
            recarrega (até 3x por sessão). */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function () {
  var KEY = "maya_css_retries";
  var MAX = 3;
  var POLL = 500;
  var BUST = 6000;
  var RELOAD_AT = 12000;
  var captured = null;
  var brokenSince = 0;
  var lastAction = 0;
  var reloading = false;

  function cssOk() {
    try {
      return !!getComputedStyle(document.documentElement).getPropertyValue("--maya-primary").trim();
    } catch (e) { return true; }
  }
  function budget() {
    try { return parseInt(sessionStorage.getItem(KEY) || "0", 10) || 0; } catch (e) { return 0; }
  }
  function setBudget(n) {
    try { sessionStorage.setItem(KEY, String(n)); } catch (e) {}
  }
  // Memoriza os <link> globais presentes na carga (fonte + globals/Tailwind).
  // Eles nunca devem sumir; se sumirem (bug de navegação), re-adicionamos.
  function capture() {
    var links = document.querySelectorAll('link[rel="stylesheet"]');
    captured = [];
    for (var i = 0; i < links.length; i++) {
      var href = links[i].getAttribute("href");
      if (href && href.indexOf("cssfresh=") < 0) captured.push(href);
    }
  }
  // Re-adiciona os <link> que sumiram. Sem bust, usa o href original (cache do
  // browser → aplica na hora, cobre o caso de remoção por navegação). Com bust,
  // acrescenta cache-busting p/ o caso de resposta corrompida presa no cache
  // immutable (URL nova = fetch fresco do CDN).
  function reinject(bust) {
    if (!captured || !captured.length) return;
    var present = {};
    var links = document.querySelectorAll('link[rel="stylesheet"]');
    for (var i = 0; i < links.length; i++) {
      var h = links[i].getAttribute("href");
      if (h) present[h.split("?")[0]] = true;
    }
    for (var j = 0; j < captured.length; j++) {
      if (present[captured[j].split("?")[0]]) continue;
      var l = document.createElement("link");
      l.rel = "stylesheet";
      l.href = bust
        ? captured[j] + (captured[j].indexOf("?") >= 0 ? "&" : "?") + "cssfresh=" + Date.now()
        : captured[j];
      document.head.appendChild(l);
    }
  }
  function reload() {
    if (reloading) return;
    var n = budget();
    if (n >= MAX) return;
    reloading = true;
    setBudget(n + 1);
    var sep = location.search ? "&" : "?";
    location.replace(location.pathname + location.search + sep + "cssretry=" + (n + 1) + "&t=" + Date.now());
  }

  capture();
  // Polling contínuo (barato): detecta o CSS ausente tanto na carga inicial
  // quanto se for removido depois. 1º re-adiciona do cache; se ainda quebrado em
  // ~6s, re-busca com cache-busting; em ~12s, recarrega (limitado por sessão).
  setInterval(function () {
    if (cssOk()) { if (brokenSince) { brokenSince = 0; setBudget(0); } return; }
    var now = Date.now();
    if (!brokenSince) brokenSince = now;
    var broken = now - brokenSince;
    if (broken < BUST) {
      if (now - lastAction > 1200) { lastAction = now; reinject(false); }
    } else if (broken < RELOAD_AT) {
      if (now - lastAction > 3000) { lastAction = now; reinject(true); }
    } else if (now - lastAction > 3000) {
      lastAction = now; reload();
    }
  }, POLL);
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
