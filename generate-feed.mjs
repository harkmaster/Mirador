#!/usr/bin/env node
/* ============================================================
   generate-feed.mjs
   Reúne las fuentes, filtra (farándula/moda/chismes/fútbol CR),
   elimina duplicados y escribe un feed.xml unificado (RSS 2.0)
   importable en cualquier lector (Feedly, Inoreader, NetNewsWire…).

   Corre dentro de GitHub Actions (no hay CORS ahí: fetch directo).
   ⚠️ Mantén FEEDS y BLOCK iguales a los de index.html.
   ============================================================ */
import { XMLParser } from "fast-xml-parser";
import { writeFileSync } from "node:fs";

/* ---------- 1. FUENTES (igual que index.html) ---------- */
export const FEEDS = [
  { name:"CRHoy",              cat:"Costa Rica", url:"https://www.crhoy.com/feed/" },
  { name:"Delfino.cr",         cat:"Costa Rica", url:"https://delfino.cr/feed" },
  { name:"Semanario U.",       cat:"Costa Rica", url:"https://semanariouniversidad.com/feed/" },
  { name:"El Observador",      cat:"Costa Rica", url:"https://observador.cr/feed/" },
  { name:"El Mundo CR",        cat:"Costa Rica", url:"https://www.elmundo.cr/feed/" },
  { name:"La República",      cat:"Costa Rica", url:"https://www.larepublica.net/rss" },
  { name:"BBC Mundo",          cat:"Mundo",      url:"https://feeds.bbci.co.uk/mundo/rss.xml" },
  { name:"El País Internac.",  cat:"Mundo",      url:"https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/internacional/portada" },
  { name:"DW Español",         cat:"Mundo",      url:"https://rss.dw.com/xml/rss-es-all" },
  { name:"France 24",          cat:"Mundo",      url:"https://www.france24.com/es/rss" },
  { name:"Euronews",           cat:"Mundo",      url:"https://es.euronews.com/rss" },
  { name:"Noticias ONU",       cat:"Mundo",      url:"https://news.un.org/feed/subscribe/es/news/all/rss.xml" },
  { name:"El País Ciencia",    cat:"Ciencia",    url:"https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/ciencia/portada" },
  { name:"El País Tecnología", cat:"Tecnología", url:"https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/tecnologia/portada" },
];

/* ---------- 2. EXCLUSIONES (igual que index.html) ---------- */
const BLOCK = {
  farandula: ["farandula","espectaculo","espectaculos","celebridad","celebridades","famoso","famosa","famosos","red carpet","alfombra roja","reality","influencer","tiktoker","cantante revela","actriz","actor revela"],
  chismes:   ["chisme","chismes","rumor","romance","infidelidad","noviazgo","ampay","vida privada","embarazo de","se separan","se divorcian","beso","escandalo amoroso"],
  moda:      ["moda","pasarela","fashion","outfit","glamour","maquillaje","belleza","tendencia de moda","look del","desfile de moda","estilismo"],
  futbolCR:  ["liga nacional","primera division","saprissa","alajuelense","herediano","cartagines","puntarenas fc","santos de guapiles","liga deportiva alajuelense","deportivo saprissa","unafut","fedefutbol","liga promerica","municipal perez zeledon","guanacasteca","sporting fc","futbol nacional","torneo nacional"],
};
const BLOCK_WORDS = Object.values(BLOCK).flat();

/* Ruido local de otros países — SOLO se aplica a fuentes no costarricenses. */
const BLOCK_FOREIGN_LOCAL = [
  "comunidad de madrid","generalitat","ayuntamiento de","diputacion","junta de andalucia",
  "mossos","ertzaintza","guardia civil","selectividad","ley del solo si","puigdemont","feijoo",
  "asamblea nacional francesa","eliseo","ayuntamiento de paris",
  "loteria nacional","sorteo de","el tiempo en","trafico en",
];

const FEED_TITLE = "El Mirador — Fuente unificada";
const FEED_LINK  = "https://github.com/";      // opcional: pon aquí la URL de tu Pages
const FEED_DESC  = "Noticias de Costa Rica e internacionales en español. Sin farándula, moda, chismes ni liga nacional.";
const MAX_ITEMS  = 120;

/* ---------- 3. helpers ---------- */
const norm = s => (s||"").toString().toLowerCase().normalize("NFD")
  .replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9áéíóúñ ]/gi," ").replace(/\s+/g," ").trim();
const stripHtml = h => (h||"").toString().replace(/<[^>]+>/g," ").replace(/&[a-z#0-9]+;/gi," ").replace(/\s+/g," ").trim();
const arr = x => x==null ? [] : Array.isArray(x) ? x : [x];
const esc = s => (s||"").toString().replace(/[<>&]/g, c=>({"<":"&lt;",">":"&gt;","&":"&amp;"}[c]));
const cdata = s => `<![CDATA[${(s||"").toString().replace(/]]>/g,"]]]]><![CDATA[>")}]]>`;

function matchAny(hay, words){
  return words.some(w => new RegExp("\\b"+norm(w).replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"\\b").test(hay));
}
function isBlocked(it){
  const hay = norm(`${it.title} ${it.categories.join(" ")} ${it.link} ${it.descRaw}`);
  if(matchAny(hay, BLOCK_WORDS)) return true;
  if(it.cat !== "Costa Rica" && matchAny(hay, BLOCK_FOREIGN_LOCAL)) return true;
  return false;
}

const parser = new XMLParser({ ignoreAttributes:false, attributeNamePrefix:"@_", removeNSPrefix:true, trimValues:true });

function pickUrl(node){
  // devuelve {image,audio,video} desde enclosure / media:content / media:thumbnail
  const out = {image:"",audio:"",video:""};
  const cands = [...arr(node.enclosure), ...arr(node.content), ...arr(node.thumbnail), ...arr(node.group?.content)];
  for(const c of cands){
    if(!c || typeof c!=="object") continue;
    const url=c["@_url"]||c["@_href"]||""; if(!url) continue;
    const t=(c["@_type"]||"").toLowerCase(), m=(c["@_medium"]||"").toLowerCase();
    if((t.startsWith("image")||m==="image"||/\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(url))&&!out.image) out.image=url;
    else if((t.startsWith("audio")||m==="audio"||/\.(mp3|ogg|m4a|aac)(\?|$)/i.test(url))&&!out.audio) out.audio=url;
    else if((t.startsWith("video")||m==="video"||/\.(mp4|webm|m4v)(\?|$)/i.test(url))&&!out.video) out.video=url;
  }
  return out;
}

export function parseItems(xml, feed){
  let j; try{ j = parser.parse(xml); }catch{ return []; }
  const ch = j?.rss?.channel || j?.feed || j?.["rdf:RDF"] || j?.RDF || {};
  const raw = [...arr(ch.item), ...arr(j?.feed?.entry), ...arr(j?.RDF?.item), ...arr(j?.["rdf:RDF"]?.item)];
  return raw.map(n=>{
    if(!n) return null;
    let link = n.link;
    if(typeof link==="object") link = link["@_href"] || link["#text"] || arr(link).map(l=>l["@_href"]).find(Boolean) || "";
    if(Array.isArray(n.link)) link = n.link.map(l=>typeof l==="object"?l["@_href"]:l).find(Boolean) || "";
    const descRaw = n.description ?? n.summary ?? n.encoded ?? "";
    const dstr = n.pubDate || n.published || n.updated || n.date || "";
    const med = pickUrl(n);
    return {
      title: stripHtml(typeof n.title==="object"?n.title["#text"]:n.title),
      link: (link||"").toString().trim(),
      descRaw: descRaw.toString(),
      excerpt: stripHtml(descRaw).slice(0,300),
      date: dstr ? new Date(dstr) : null,
      categories: arr(n.category).map(c=> typeof c==="object" ? (c["#text"]||c["@_term"]||"") : c).filter(Boolean),
      source: feed.name, cat: feed.cat, ...med,
    };
  }).filter(Boolean);
}

export function dedupe(items){
  const seen=new Set(), out=[]; let dropped=0;
  for(const it of items){
    const key = norm(it.title).split(" ").slice(0,9).join(" ");
    if(!key){ continue; }
    if(seen.has(key)){ dropped++; continue; }
    seen.add(key); out.push(it);
  }
  return {out, dropped};
}

export function buildRss(items){
  const now = new Date().toUTCString();
  const body = items.map(it=>{
    const guid = it.link || (it.source+":"+it.title);
    let media = "";
    if(it.image){ media += `\n      <media:content url="${esc(it.image)}" medium="image"/>\n      <media:thumbnail url="${esc(it.image)}"/>`; }
    if(it.audio){ media += `\n      <enclosure url="${esc(it.audio)}" type="audio/mpeg"/>`; }
    if(it.video){ media += `\n      <enclosure url="${esc(it.video)}" type="video/mp4"/>`; }
    return `    <item>
      <title>${cdata(it.title)}</title>
      <link>${esc(it.link)}</link>
      <guid isPermaLink="false">${esc(guid)}</guid>
      <dc:creator>${cdata(it.source)}</dc:creator>
      <category>${cdata(it.cat)}</category>
      <pubDate>${it.date && !isNaN(it.date) ? it.date.toUTCString() : now}</pubDate>
      <description>${cdata(it.excerpt)}</description>${media}
    </item>`;
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>${esc(FEED_TITLE)}</title>
    <link>${esc(FEED_LINK)}</link>
    <description>${esc(FEED_DESC)}</description>
    <language>es</language>
    <lastBuildDate>${now}</lastBuildDate>
    <generator>El Mirador (GitHub Actions)</generator>
${body}
  </channel>
</rss>
`;
}

async function fetchText(url){
  const res = await fetch(url, { headers:{ "User-Agent":"Mozilla/5.0 ElMirador/1.0 (+github actions)" }, redirect:"follow" });
  if(!res.ok) throw new Error("HTTP "+res.status);
  return res.text();
}

async function main(){
  let all=[]; const report=[];
  await Promise.all(FEEDS.map(async f=>{
    try{
      const xml = await fetchText(f.url);
      const items = parseItems(xml, f);
      all = all.concat(items);
      report.push(`✓ ${f.name} (${items.length})`);
    }catch(e){ report.push(`✗ ${f.name} — ${e.message}`); }
  }));

  all = all.filter(it => it.title && !isBlocked(it));
  const { out, dropped } = dedupe(all);
  out.sort((a,b)=>(b.date?.getTime()||0)-(a.date?.getTime()||0));
  const final = out.slice(0, MAX_ITEMS);

  writeFileSync("feed.xml", buildRss(final), "utf8");
  console.log(report.sort().join("\n"));
  console.log(`\n→ feed.xml escrito: ${final.length} notas · ${dropped} duplicados descartados`);
}

// ejecuta main solo si se invoca directamente (permite importar para tests)
if (process.argv[1] && process.argv[1].endsWith("generate-feed.mjs")) main();
