// A página: busca, ficha e desenho. A física roda em Blood (bolhas.wasm) e escreve as posições
// na memória que o WebGL lê direto, então cada quadro é uma cópia de buffer e um draw call.

const TIPOS = {
  1: ['Normal', 'normal', '#b4b7a6'], 2: ['Lutador', 'fighting', '#e08457'], 3: ['Voador', 'flying', '#9db9ee'],
  4: ['Venenoso', 'poison', '#bb86d6'], 5: ['Terrestre', 'ground', '#d8ab6a'], 6: ['Pedra', 'rock', '#c3b07f'],
  7: ['Inseto', 'bug', '#a9c548'], 8: ['Fantasma', 'ghost', '#9a8bcb'], 9: ['Aço', 'steel', '#92b3c0'],
  10: ['Fogo', 'fire', '#fb8f55'], 11: ['Água', 'water', '#5fa8ee'], 12: ['Planta', 'grass', '#70c46b'],
  13: ['Elétrico', 'electric', '#f4cc3f'], 14: ['Psíquico', 'psychic', '#f7819e'], 15: ['Gelo', 'ice', '#74d2cf'],
  16: ['Dragão', 'dragon', '#7d8df0'], 17: ['Sombrio', 'dark', '#8f8593'], 18: ['Fada', 'fairy', '#f0a0dc'],
};
const STATS = ['PS', 'Ataque', 'Defesa', 'Ataque esp.', 'Defesa esp.', 'Velocidade'];
const ARTE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/';
const FLUTUANTES = 10; // campos de Corpo em bolhas.blood
const CELULAS = 4097;
const DENSIDADE = 0.58; // fração do mundo coberta por bolhas
const RAIO_MIN = 13;
const RAIO_MAX = 30;
const CENA = 17; // campos de Cena em bolhas.blood
const RAIO_PERTO = 100; // raio na tela com o zoom todo aproximado, em pixels

const $ = id => document.getElementById(id);
const tela = $('tanque'), busca = $('busca'), conta = $('conta'), rotulo = $('rotulo'), ficha = $('ficha'), detalhes = $('detalhes'), aviso = $('aviso');
const calmo = matchMedia('(prefers-reduced-motion: reduce)');
const limpar = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const titulo = s => s.split('-').map(p => p[0].toUpperCase() + p.slice(1)).join(' ');
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);

iniciar().catch(erro => {
  console.error(erro);
  busca.disabled = true;
  busca.placeholder = 'Não foi possível carregar. Recarregue a página.';
});

async function iniciar() {
  const atlasPronto = fetch('/atlas.webp').then(r => { if (!r.ok) throw new Error(`atlas: ${r.status}`); return r.blob(); })
    .then(b => createImageBitmap(b, { premultiplyAlpha: 'premultiply' }));
  atlasPronto.catch(() => {});
  const [catalogo, modulo] = await Promise.all([
    fetch('/api/pokemon').then(r => { if (!r.ok) throw new Error(`catálogo: ${r.status}`); return r.json(); }),
    WebAssembly.instantiateStreaming(fetch('/bolhas.wasm')),
  ]);
  const lista = catalogo.pokemon;
  const n = lista.length;
  for (const p of lista) {
    p.titulo = titulo(p.nome);
    p.texto = limpar(p.nome.replaceAll('-', ' '));
    p.nomesTipos = p.tipos.flatMap(t => [limpar(TIPOS[t][0]), TIPOS[t][1]]);
  }

  // Memória do WebAssembly: tudo é alocado aqui, uma vez, e nunca mais cresce.
  const w = modulo.instance.exports;
  w.__wasm_call_ctors?.();
  const alocar = bytes => {
    const p = w.blood_alloc(bytes, 16) >>> 0;
    if (!p) throw new Error('sem memória para a simulação');
    return p;
  };
  const pCorpos = alocar(n * FLUTUANTES * 4), pCena = alocar(CENA * 4), pInicio = alocar(CELULAS * 4), pItens = alocar(n * 4);
  const corpos = new Float32Array(w.memory.buffer, pCorpos, n * FLUTUANTES).fill(0);
  const cena = new Float32Array(w.memory.buffer, pCena, CENA);

  // Bolhas um pouco maiores para Pokémon mais altos, em escala logarítmica.
  let areaMedia = 0;
  lista.forEach((p, i) => {
    const porte = Math.min(1.35, Math.max(0.78, 0.72 + 0.24 * Math.log10(p.altura + 1)));
    corpos[i * FLUTUANTES + 8] = porte;
    areaMedia += Math.PI * porte * porte / n;
  });

  let tempo = 0, antes = 0;
  const mundo = { w: 0, h: 0 };
  // Pixels da tela por unidade do mundo. A câmera fica sempre no centro, junto com a barra: se ela
  // andasse, a barra varreria o mundo empurrando as bolhas.
  const zoom = { atual: 0, alvo: 0, min: 1, max: 1, busca: 1 };
  const semente = crypto.getRandomValues(new Uint32Array(1))[0]; // outra a cada carga: sorteia os lugares
  let semeada = Infinity; // proporção do mundo na última semeadura
  let largura = 0, altura = 0, raio = 0, foco = -1, selecionado = -1, achados = lista.map((_, i) => i), buscando = false;
  const desenho = criarDesenho(tela, lista, catalogo);
  atlasPronto.then(desenho.atlas, erro => { console.error(erro); aviso.textContent = 'As imagens não carregaram.'; });

  function medir() {
    largura = innerWidth; altura = innerHeight;
    const antes = zoom.min;
    raio = Math.min(RAIO_MAX, Math.max(RAIO_MIN, Math.sqrt(DENSIDADE * largura * altura / (n * areaMedia))));
    // No zoom mais afastado o mundo inteiro cabe exatamente na tela.
    const escala = Math.max(1, Math.sqrt(raio * raio * n * areaMedia / (DENSIDADE * largura * altura)));
    const antigoW = mundo.w, antigoH = mundo.h;
    mundo.w = largura * escala; mundo.h = altura * escala;
    zoom.min = 1 / escala;
    zoom.max = RAIO_PERTO / raio;
    if (!zoom.alvo) zoom.atual = zoom.alvo = zoom.busca = (largura < 760 ? 30 : 38) / raio;
    else for (const k of ['atual', 'alvo', 'busca']) zoom[k] = limitar(zoom[k] * zoom.min / antes);
    desenho.tamanho(largura, altura);
    montarCena(0);
    // Janela esticada: bolhas e casas esticam junto. Tela girada (ou começo): nasce tudo de novo.
    const proporcao = mundo.w / mundo.h;
    if (Math.max(proporcao / semeada, semeada / proporcao) > 1.4) {
      semeada = proporcao;
      w.bolhas_semear(pCorpos, n, pCena, semente);
      return;
    }
    const ex = mundo.w / antigoW, ey = mundo.h / antigoH;
    for (let k = 0; k < corpos.length; k += FLUTUANTES) {
      corpos[k] *= ex; corpos[k + 6] *= ex;
      corpos[k + 1] *= ey; corpos[k + 7] *= ey;
    }
  }

  const limitar = z => Math.max(zoom.min, Math.min(zoom.max, z));

  function montarCena(dt) {
    const b = $('barra'), z = zoom.atual;
    const livre = largura * altura - b.offsetWidth * b.offsetHeight;
    const raioBusca = Math.min(largura < 760 ? 48 : 72, Math.max(8, Math.sqrt(0.5 * livre / (Math.max(1, achados.length) * areaMedia))));
    // Os achados cabem na tela no zoom em que a busca começou; dali em diante o zoom vale para eles também.
    const area = buscando ? Math.min(z, zoom.busca) : z;
    const w = largura / area, h = altura / area;
    cena.set([
      mundo.w, mundo.h, (mundo.w - w) / 2, (mundo.h - h) / 2, w, h,
      b.offsetWidth / 2 / z, b.offsetHeight / 2 / z, 10 / z,
      raio, raioBusca / zoom.busca, 44 / z, buscando ? 1 : 0, foco >= 0 ? foco : selecionado, tempo, dt, calmo.matches ? 0 : 1,
    ]);
  }

  const naTela = (i, eixo) => eixo
    ? (corpos[i * FLUTUANTES + 1] - mundo.h / 2) * zoom.atual + altura / 2
    : (corpos[i * FLUTUANTES] - mundo.w / 2) * zoom.atual + largura / 2;

  // Busca: todas as palavras precisam bater com o nome, o número ou um tipo.
  function filtrar() {
    const palavras = limpar(busca.value).replaceAll('-', ' ').split(/\s+/).filter(Boolean);
    if (!buscando && palavras.length) zoom.busca = zoom.alvo;
    buscando = palavras.length > 0;
    achados = [];
    lista.forEach((p, i) => {
      const bate = palavras.every(q => {
        const num = q.match(/^#?0*(\d+)$/);
        if (num) return p.numero === +num[1];
        return p.texto.includes(q) || (q.length > 2 && p.nomesTipos.some(t => t.startsWith(q)));
      });
      corpos[i * FLUTUANTES + 9] = buscando && bate ? 1 : 0;
      if (bate) achados.push(i);
    });
    foco = -1; selecionado = -1;
    conta.textContent = buscando ? (achados.length ? `${achados.length} de ${n}` : 'Nenhum') : `${n}`;
  }

  function escolher(passo) {
    // Sem busca, as setas percorrem só as bolhas que estão à vista.
    const opcoes = buscando ? achados : achados.filter(i => {
      const x = naTela(i, 0), y = naTela(i, 1);
      return x > 0 && x < largura && y > 0 && y < altura;
    });
    if (!opcoes.length) return;
    const k = opcoes.indexOf(selecionado);
    selecionado = opcoes[k < 0 ? (passo > 0 ? 0 : opcoes.length - 1) : (k + passo + opcoes.length) % opcoes.length];
    foco = -1;
    const p = lista[selecionado];
    aviso.textContent = `${p.titulo}, número ${p.numero}. Enter abre a ficha.`;
  }

  function abrir(i, comTeclado) {
    selecionado = i;
    preencherFicha(lista[i], i, atlasPronto, catalogo);
    const estava = !ficha.hidden;
    ficha.hidden = false;
    ficha.scrollTop = 0;
    if (lugar && !estava) mover(lugar.x, lugar.y, true);
    if (comTeclado) ficha.focus();
  }
  function fechar() {
    if (ficha.hidden) return;
    ficha.hidden = true; selecionado = -1;
    busca.focus({ preventScroll: true });
  }

  // A ficha fica onde a pessoa a deixou. Pode sair em parte da tela, mas sempre sobra um pedaço para puxar.
  let lugar = null, pega = null;
  function mover(x, y, inteira) {
    const w = ficha.offsetWidth, h = ficha.offsetHeight, sobra = 100;
    const [x0, x1, y1] = inteira ? [0, largura - w, altura - h] : [sobra - w, largura - sobra, altura - 60];
    lugar = { x: Math.max(x0, Math.min(x1, x)), y: Math.max(0, Math.min(y1, y)) };
    ficha.classList.add('movida');
    ficha.style.left = `${lugar.x}px`; ficha.style.top = `${lugar.y}px`;
  }
  ficha.addEventListener('pointerdown', e => {
    const botao = e.target.closest('button');
    if (e.button || !e.isPrimary || (botao && botao.id !== 'alca')) return;
    // No toque só a alça e a imagem puxam: no resto da ficha o dedo rola o conteúdo.
    if (e.pointerType !== 'mouse' && !e.target.closest('#alca, .arte')) return;
    const r = ficha.getBoundingClientRect();
    if (e.clientX - r.left > ficha.clientWidth) return; // barra de rolagem
    pega = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top };
    ficha.setPointerCapture(e.pointerId);
    ficha.classList.add('puxada');
  });
  ficha.addEventListener('pointermove', e => { if (pega?.id === e.pointerId) mover(e.clientX - pega.dx, e.clientY - pega.dy); });
  for (const fim of ['pointerup', 'pointercancel']) {
    ficha.addEventListener(fim, () => { pega = null; ficha.classList.remove('puxada'); });
  }
  $('alca').addEventListener('keydown', e => {
    const passo = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!passo) return;
    e.preventDefault();
    const r = ficha.getBoundingClientRect();
    mover(r.left + passo[0] * 24, r.top + passo[1] * 24);
  });

  // Ficha completa: o módulo só é baixado no primeiro uso.
  let completa = null;
  $('mais').addEventListener('click', async () => {
    const i = selecionado;
    try {
      completa ??= import('/detalhes.js').then(m => m.criarDetalhes(detalhes, {
        TIPOS, STATS, ARTE, titulo, lista, par, medidas, stats, filtrarTipo,
        desenharSprite: (c, j) => desenharSprite(c, j, atlasPronto, catalogo),
      }));
      const d = await completa;
      ficha.hidden = true; selecionado = -1;
      d.abrir(i);
    } catch (erro) {
      console.error(erro);
      completa = null;
      $('mais').textContent = 'Não abriu. Tentar de novo';
    }
  });
  $('d-fechar').addEventListener('click', () => detalhes.close());
  detalhes.addEventListener('click', e => { if (e.target === detalhes) detalhes.close(); });
  detalhes.addEventListener('close', () => busca.focus({ preventScroll: true }));

  function filtrarTipo(nome) {
    busca.value = nome.toLowerCase();
    fechar(); filtrar();
  }

  busca.addEventListener('input', filtrar);
  $('barra').addEventListener('submit', e => {
    e.preventDefault();
    const alvo = selecionado >= 0 ? selecionado : buscando ? achados[0] : undefined;
    if (alvo !== undefined) abrir(alvo, true);
  });
  busca.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); escolher(e.key === 'ArrowDown' ? 1 : -1); }
  });
  addEventListener('keydown', e => {
    if (e.key !== 'Escape' || detalhes.open) return;
    if (!ficha.hidden) fechar();
    else if (busca.value) { busca.value = ''; filtrar(); }
  });
  $('fechar').addEventListener('click', fechar);
  $('f-tipos').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) filtrarTipo(b.textContent);
  });

  // Ponteiro: passar destaca, tocar abre. Rolagem e pinça só mudam o zoom; a página nunca rola.
  const tocar = e => w.bolhas_tocar(pCorpos, n, pCena,
    (e.clientX - largura / 2) / zoom.atual + mundo.w / 2, (e.clientY - altura / 2) / zoom.atual + mundo.h / 2);
  const dedos = new Map();
  let mouse = null, pinca = 0, parado = false;
  const abertura = () => { const [a, b] = [...dedos.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  tela.addEventListener('pointerdown', e => {
    tela.setPointerCapture(e.pointerId);
    dedos.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    if (dedos.size === 1) parado = true;
    if (dedos.size === 2) { parado = false; pinca = abertura(); }
  });
  tela.addEventListener('pointermove', e => {
    mouse = e.pointerType === 'mouse' ? e : null;
    const d = dedos.get(e.pointerId);
    if (!d) return;
    d.x = e.clientX; d.y = e.clientY;
    if (Math.hypot(d.x - d.x0, d.y - d.y0) > 8) parado = false;
    if (dedos.size === 2 && pinca) {
      const agora = abertura();
      zoom.alvo = limitar(zoom.alvo * agora / pinca);
      pinca = agora;
    }
  });
  tela.addEventListener('pointerup', e => {
    if (parado && dedos.size === 1) {
      const i = tocar(e);
      if (i >= 0) abrir(i, false); else fechar();
    }
    dedos.delete(e.pointerId);
  });
  tela.addEventListener('pointercancel', e => { dedos.delete(e.pointerId); parado = false; });
  tela.addEventListener('pointerleave', () => { mouse = null; });
  addEventListener('wheel', e => {
    if (ficha.contains(e.target) || detalhes.contains(e.target)) return;
    e.preventDefault();
    const pixels = e.deltaY * [1, 16, altura][e.deltaMode];
    // Pinça no touchpad chega como rolagem com Ctrl e passos bem menores.
    zoom.alvo = limitar(zoom.alvo * Math.exp(-Math.max(-240, Math.min(240, pixels)) * (e.ctrlKey ? 0.01 : 0.0016)));
  }, { passive: false });
  addEventListener('resize', () => { medir(); if (lugar && !ficha.hidden) mover(lugar.x, lugar.y, true); });

  function quadro(agora) {
    const dt = Math.min((agora - antes) / 1000, 1 / 30);
    antes = agora; tempo += dt;
    zoom.atual += (zoom.alvo - zoom.atual) * (calmo.matches ? 1 : 1 - Math.exp(-9 * dt));
    if (mouse) {
      foco = tocar(mouse);
      tela.classList.toggle('sobre', foco >= 0);
    } else foco = -1;
    montarCena(dt);
    w.bolhas_passo(pCorpos, n, pCena, pInicio, CELULAS, pItens, n);
    desenho.pintar(corpos, mundo, zoom.atual, raio);
    rotular(foco >= 0 ? foco : selecionado);
    requestAnimationFrame(quadro);
  }

  function rotular(i) {
    rotulo.hidden = i < 0;
    if (i < 0) return;
    if (rotulo.textContent !== lista[i].titulo) rotulo.textContent = lista[i].titulo;
    const r = corpos[i * FLUTUANTES + 2] * zoom.atual, meia = rotulo.offsetWidth / 2;
    const x = Math.max(meia + 6, Math.min(largura - meia - 6, naTela(i, 0)));
    const abaixo = naTela(i, 1) + r + 6;
    // Abaixo da bolha, a não ser que ali esteja a barra ou a borda da tela.
    const b = $('barra'), topo = (altura - b.offsetHeight) / 2 - 6;
    const naBarra = abaixo + 30 > topo && abaixo < topo + b.offsetHeight + 12 && Math.abs(x - largura / 2) < b.offsetWidth / 2 + meia;
    const y = naBarra || abaixo + 30 > altura ? abaixo - 2 * r - 40 : abaixo;
    rotulo.style.transform = `translate(${x - meia}px, ${y}px)`;
  }

  filtrar();
  medir();
  requestAnimationFrame(t => { antes = t; quadro(t); });
}

function preencherFicha(p, i, atlasPronto, catalogo) {
  ficha.style.setProperty('--tipo', TIPOS[p.tipos[0]][2]);
  $('f-numero').textContent = `N.º ${String(p.numero).padStart(4, '0')}`;
  $('f-nome').textContent = p.titulo;
  $('f-tipos').replaceChildren(...p.tipos.map(t => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = TIPOS[t][0]; b.title = `Ver todos do tipo ${TIPOS[t][0]}`;
    b.style.setProperty('--tipo', TIPOS[t][2]);
    return b;
  }));
  $('f-medidas').replaceChildren(...medidas(p));
  $('f-stats').replaceChildren(...stats(p));
  $('mais').textContent = 'Mais informações';

  // O sprite do atlas aparece na hora; a arte grande entra por cima quando chega.
  const caixa = $('f-caixa'), arte = $('f-arte');
  caixa.classList.remove('pronta');
  desenharSprite($('f-sprite'), i, atlasPronto, catalogo);
  arte.onload = () => caixa.classList.add('pronta');
  arte.src = `${ARTE}${p.id}.png`;
}

/** Copia o sprite do atlas para um canvas de 96 × 96. Se o canvas mudar de dono antes, vale o último pedido. */
function desenharSprite(canvas, i, atlasPronto, { colunas, celula }) {
  const c = canvas.getContext('2d');
  canvas.dataset.dono = i;
  c.clearRect(0, 0, 96, 96);
  atlasPronto.then(img => {
    if (canvas.dataset.dono !== `${i}`) return;
    const m = (celula - 96) / 2;
    c.drawImage(img, i % colunas * celula + m, Math.floor(i / colunas) * celula + m, 96, 96, 0, 0, 96, 96);
  }, () => {});
}

function medidas(p) {
  const numero = (v, unidade) => `${(v / 10).toLocaleString('pt-BR')} ${unidade}`;
  return [par('Altura', numero(p.altura, 'm')), par('Peso', numero(p.peso, 'kg')), par('Geração', p.geracao)];
}

function stats(p) {
  return p.stats.map((v, k) => {
    const linha = par(STATS[k], v), barra = document.createElement('i');
    barra.style.setProperty('--v', `${v / 2.55}%`);
    linha.append(barra);
    return linha;
  });
}

function par(nome, valor) {
  const d = document.createElement('div'), a = document.createElement('dt'), b = document.createElement('dd');
  a.textContent = nome; b.textContent = valor;
  d.append(a, b);
  return d;
}

const VERTICE = `#version 300 es
layout(location=0) in vec4 corpo;
layout(location=1) in vec3 recorte;
layout(location=2) in vec3 corA;
layout(location=3) in vec3 corB;
uniform vec2 tela, centro, atlas;
uniform float zoom;
out vec2 p, uv; out vec3 a, b; flat out float brilho, raio;
void main() {
  p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  float r = corpo.z * zoom;
  vec2 pos = ((corpo.xy - centro) * zoom + p * (r + 1.)) / tela * 2.;
  gl_Position = vec4(pos.x, -pos.y, 0, 1);
  p *= (r + 1.) / max(r, .01);
  uv = (recorte.xy + p * recorte.z) / atlas;
  a = corA; b = corB; brilho = corpo.w; raio = r;
}`;

const FRAGMENTO = `#version 300 es
precision highp float;
in vec2 p, uv; in vec3 a, b; flat in float brilho, raio;
uniform sampler2D sprites;
uniform float ponto;
out vec4 saida;
void main() {
  // A bolha é desenhada numa grade de pontos: todo o cálculo usa o centro do ponto, sem degradê.
  // Raio inteiro em pontos, senão sobra uma pontinha solta nos polos.
  float n = max(round(raio / ponto), 1.);
  vec2 casa = floor(p * n);
  vec2 q = (casa + .5) / n;
  float d = length(q), passo = 1. / n;
  vec4 s = texture(sprites, uv, -.6);
  // Fora do recorte começa a célula vizinha do atlas.
  s *= step(max(abs(p.x), abs(p.y)), .79) * step(length(p), 1.);
  if (d > 1.) discard;

  // Dois tipos: o segundo pinta a parte de baixo, com uma faixa em xadrez na divisa.
  float xadrez = mod(casa.x + casa.y, 2.);
  float divisa = q.y + q.x * .35;
  vec3 cor = divisa > .26 || (divisa > .08 && xadrez > .5) ? b : a;

  float luz = dot(q, vec2(-.64, -.77));
  vec4 c = vec4(mix(cor, vec3(1), .5), .5);
  if (d > .74 && luz < -.1) c = vec4(cor, .72);
  if (d > 1. - 2.2 * passo) c = vec4(luz > .2 ? mix(cor, vec3(1), .45) : cor * .86, .92);
  if (d > 1. - 1.1 * passo) c = vec4(cor * .5, 1.);
  c.rgb *= c.a;
  c = s + c * (1. - s.a);

  // Reflexo em blocos: um arco no alto à esquerda, um ponto solto e outro no lado oposto.
  float arco = step(abs(d - .76), 1.1 * passo) * step(.9 * d, luz);
  vec2 solto = abs(q - vec2(-.2, -.76)), oposto = abs(q - vec2(.5, .58));
  float bloco = 1.05 * passo;
  float reflexo = max(arco, step(max(solto.x, solto.y), bloco)) * .95;
  reflexo = max(reflexo, step(max(oposto.x, oposto.y), bloco) * .7);
  reflexo *= step(12., n); // numa bolha minúscula o reflexo cobriria o Pokémon
  c = vec4(reflexo) + c * (1. - reflexo);
  saida = c * brilho;
}`;

/** WebGL2 com instâncias: todas as bolhas saem em um único draw call. */
function criarDesenho(canvas, lista, { colunas, celula }) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('este navegador não tem WebGL2');
  const prog = gl.createProgram();
  for (const [tipo, fonte] of [[gl.VERTEX_SHADER, VERTICE], [gl.FRAGMENT_SHADER, FRAGMENTO]]) {
    const s = gl.createShader(tipo);
    gl.shaderSource(s, fonte); gl.compileShader(s); gl.attachShader(prog, s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  }
  gl.linkProgram(prog); gl.useProgram(prog);
  const u = nome => gl.getUniformLocation(prog, nome);
  const uTela = u('tela'), uCentro = u('centro'), uZoom = u('zoom'), uPonto = u('ponto');

  const atributo = (local, tam, passo, desloca) => {
    gl.enableVertexAttribArray(local);
    gl.vertexAttribPointer(local, tam, gl.FLOAT, false, passo, desloca);
    gl.vertexAttribDivisor(local, 1);
  };
  // Fixo por Pokémon: centro e meio lado do recorte no atlas, e as cores dos tipos.
  const fixos = new Float32Array(lista.flatMap((p, i) => {
    const x = (i % colunas + 0.5) * celula, y = (Math.floor(i / colunas) + 0.5) * celula;
    return [x, y, p.lado / 2 / 0.74, ...rgb(TIPOS[p.tipos[0]][2]), ...rgb(TIPOS[p.tipos[1] ?? p.tipos[0]][2])];
  }));
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, fixos, gl.STATIC_DRAW);
  atributo(1, 3, 36, 0); atributo(2, 3, 36, 12); atributo(3, 3, 36, 24);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, lista.length * FLUTUANTES * 4, gl.DYNAMIC_DRAW);
  atributo(0, 4, FLUTUANTES * 4, 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  gl.uniform2f(u('atlas'), colunas * celula, Math.ceil(lista.length / colunas) * celula);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  return {
    atlas(img) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    },
    tamanho(w, h) {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uTela, w, h);
    },
    pintar(corpos, mundo, zoom, raio) {
      gl.uniform2f(uCentro, mundo.w / 2, mundo.h / 2);
      gl.uniform1f(uZoom, zoom);
      // Uma bolha média tem 36 pontos de diâmetro, mas nenhum ponto fica menor que 1,5 pixel físico.
      gl.uniform1f(uPonto, Math.max(1.5 * innerWidth / canvas.width, raio * zoom / 18));
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, corpos);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, lista.length);
    },
  };
}
