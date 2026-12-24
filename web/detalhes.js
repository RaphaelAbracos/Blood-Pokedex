// A ficha completa. Só é carregada quando alguém a abre pela primeira vez.
// Nomes de golpes, habilidades e textos de jogo ficam em inglês: a PokeAPI não os tem em português.

const CLASSES = { 1: 'Status', 2: 'Físico', 3: 'Especial' };
const CRESCIMENTO = {
  slow: 'Lento', medium: 'Médio', fast: 'Rápido', 'medium-slow': 'Médio-lento',
  'slow-then-very-fast': 'Errático', 'fast-then-very-slow': 'Flutuante',
};
const OVOS = {
  monster: 'Monstro', water1: 'Água 1', water2: 'Água 2', water3: 'Água 3', bug: 'Inseto', flying: 'Voador',
  ground: 'Campo', fairy: 'Fada', plant: 'Planta', humanshape: 'Humanoide', mineral: 'Mineral',
  indeterminate: 'Amorfo', ditto: 'Ditto', dragon: 'Dragão', 'no-eggs': 'Nenhum',
};
const VARIACOES = {
  front: 'Frente', back: 'Costas', shiny: 'brilhante', female: 'fêmea', gray: 'cinza', gbc: 'GBC',
  animated: 'animado', icons: 'ícone',
};
const FONTES = { home: 'HOME', showdown: 'Showdown', dream_world: 'Dream World', 'official-artwork': 'Arte oficial' };

/** Cria um elemento. Filhos em texto entram como texto, nunca como HTML. */
function el(nome, props = {}, ...filhos) {
  const e = document.createElement(nome);
  const { estilo, ...resto } = props;
  Object.assign(e, resto);
  for (const k in estilo) e.style.setProperty(k, estilo[k]);
  e.append(...filhos.filter(f => f != null));
  return e;
}

const linha = s => s.replace(/[\n\f\u00ad]+/g, ' ');

/** `base` traz o que a página já sabe: catálogo, atlas e as peças comuns às duas fichas. */
export function criarDetalhes(janela, base) {
  const { TIPOS, titulo, lista, medidas, stats, desenharSprite, filtrarTipo, ARTE } = base;
  const corpo = janela.querySelector('.corpo');
  const porId = new Map(lista.map((p, i) => [p.id, i]));
  let aberto = -1, referencia = null, jogoEscolhido = null, som = null;

  const pegar = async url => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(r.status === 404 || r.status >= 500 ? await r.text() : `Erro ${r.status}.`);
    return (await r.json()).data;
  };
  const pegarReferencia = () => referencia ??= pegar('/api/referencia').then(montarReferencia)
    .catch(erro => { referencia = null; throw erro; });

  function montarReferencia(d) {
    const maquinas = new Map();
    for (const m of d.maquinas) {
      const k = `${m.version_group_id}:${m.move_id}`;
      maquinas.set(k, [...(maquinas.get(k) ?? []), m.item.name.toUpperCase()]);
    }
    return {
      maquinas,
      golpes: new Map(d.golpes.map(g => [g.id, { ...g, titulo: g.nomes[0]?.name ?? titulo(g.name) }])),
      metodos: new Map(d.metodos.map(m => [m.id, m.name])),
      jogos: d.jogos.map(j => ({ id: j.id, titulo: j.versions.map(v => v.nomes[0]?.name).filter(Boolean).join(' / ') || titulo(j.name) })),
    };
  }

  const chip = (t, extra) => el('span', { className: 'chip', estilo: { '--tipo': TIPOS[t][2] } }, TIPOS[t][0], extra);
  const secao = (nome, ...filhos) => el('section', {}, el('h3', {}, nome), ...filhos);
  const figura = i => {
    const c = el('canvas', { width: 96, height: 96, className: 'mini' });
    desenharSprite(c, i);
    return c;
  };

  async function abrir(i) {
    const p = lista[i];
    aberto = i;
    som?.pause();
    janela.style.setProperty('--tipo', TIPOS[p.tipos[0]][2]);
    const sprite = el('canvas', { width: 96, height: 96 });
    desenharSprite(sprite, i);
    const arte = el('img', { alt: '', width: 475, height: 475 });
    const caixa = el('div', { className: 'arte' }, sprite, arte);
    arte.onload = () => caixa.classList.add('pronta');
    arte.src = `${ARTE}${p.id}.png`;

    const resumo = el('div', { className: 'resumo' });
    const topo = el('header', {}, caixa, el('div', { className: 'quem' },
      el('p', { className: 'numero' }, `N.º ${String(p.numero).padStart(4, '0')}`),
      el('h2', { id: 'd-nome' }, p.titulo),
      el('div', { className: 'tipos' }, ...p.tipos.map(t => {
        const b = el('button', { type: 'button', title: `Ver todos do tipo ${TIPOS[t][0]}`, estilo: { '--tipo': TIPOS[t][2] } }, TIPOS[t][0]);
        b.onclick = () => { janela.close(); filtrarTipo(TIPOS[t][0]); };
        return b;
      })), resumo));
    const quadroStats = el('dl', { className: 'stats' }, ...stats(p));
    const quadroMedidas = el('dl', { className: 'medidas' }, ...medidas(p));
    const resto = el('div', { className: 'resto' }, el('p', { className: 'espera', role: 'status' }, 'Buscando os detalhes…'));
    corpo.replaceChildren(topo, secao('Dados', quadroMedidas), secao('Stats', quadroStats), resto);
    if (!janela.open) janela.showModal();
    corpo.scrollTop = 0;

    try {
      const [ref, dados] = await Promise.all([pegarReferencia(), pegar(`/api/pokemon/${p.id}`)]);
      if (aberto !== i) return;
      const d = dados.pokemon[0];
      resumo.append(...apresentar(d));
      quadroMedidas.append(...criacao(d));
      quadroStats.append(...somar(p, d));
      resto.replaceChildren(...[
        defesas(d), habilidades(d), evolucao(d, i), formas(d, i), golpes(d, ref), sprites(d),
      ].filter(Boolean));
    } catch (erro) {
      if (aberto !== i) return;
      console.error(erro);
      const b = el('button', { type: 'button', className: 'acao' }, 'Tentar de novo');
      b.onclick = () => abrir(i);
      const motivo = erro instanceof TypeError ? 'Sem conexão com o servidor.' : erro.message;
      resto.replaceChildren(el('p', { className: 'espera', role: 'alert' }, motivo), b);
    }
  }

  function apresentar(d) {
    const e = d.especie;
    const raro = e.is_legendary ? 'Lendário' : e.is_mythical ? 'Mítico' : e.is_baby ? 'Bebê' : null;
    const partes = [];
    if (e.nomes[0]?.genus || raro) partes.push(el('p', {}, el('span', { lang: 'en' }, e.nomes[0]?.genus ?? ''), raro && ` · ${raro}`));
    if (e.textos[0]) partes.push(el('p', { className: 'texto', lang: 'en' }, linha(e.textos[0].flavor_text)));
    const grito = d.pokemoncries[0]?.cries.latest ?? d.pokemoncries[0]?.cries.legacy;
    if (grito) {
      const b = el('button', { type: 'button', className: 'acao' }, 'Ouvir o grito');
      b.onclick = () => {
        som?.pause();
        som = new Audio(grito);
        som.volume = 0.4;
        som.play().catch(() => { b.textContent = 'O grito não tocou'; });
      };
      partes.push(b);
    }
    return partes;
  }

  function criacao(d) {
    const e = d.especie, femea = e.gender_rate * 12.5;
    const pct = v => `${v.toLocaleString('pt-BR')}%`;
    return [
      ['Gênero', e.gender_rate < 0 ? 'Sem gênero' : `♂ ${pct(100 - femea)} ♀ ${pct(femea)}`],
      ['Taxa de captura', e.capture_rate], ['Amizade inicial', e.base_happiness], ['Experiência base', d.base_experience],
      ['Crescimento', CRESCIMENTO[e.growthrate?.name]], ['Ciclos do ovo', e.hatch_counter],
      ['Grupos de ovo', e.pokemonegggroups.map(g => OVOS[g.egggroup.name] ?? titulo(g.egggroup.name)).join(', ')],
    ].filter(([, v]) => v != null && v !== '').map(([a, b]) => base.par(a, b));
  }

  function somar(p, d) {
    const esforco = d.pokemonstats.map((s, k) => s.effort && `${s.effort} ${base.STATS[k]}`).filter(Boolean).join(', ');
    return [base.par('Total', p.stats.reduce((a, b) => a + b, 0)), ...(esforco ? [base.par('EVs que dá', esforco)] : [])];
  }

  function defesas(d) {
    const fator = {};
    for (const { type } of d.pokemontypes) {
      for (const f of type.eficacias) if (TIPOS[f.damage_type_id]) fator[f.damage_type_id] = (fator[f.damage_type_id] ?? 1) * f.damage_factor / 100;
    }
    const faixas = [[4, '4×'], [2, '2×'], [0.5, '½×'], [0.25, '¼×'], [0, '0×']];
    return secao('Dano recebido', el('dl', { className: 'defesas' }, ...faixas.map(([v, nome]) => {
      const tipos = Object.keys(fator).filter(t => fator[t] === v);
      return tipos.length ? el('div', {}, el('dt', {}, nome), el('dd', {}, ...tipos.map(t => chip(t)))) : null;
    })));
  }

  function habilidades(d) {
    const vistas = new Set();
    const unicas = d.pokemonabilities.filter(a => a.ability && !vistas.has(a.ability.name) && vistas.add(a.ability.name));
    if (!unicas.length) return null;
    return secao('Habilidades', el('dl', { className: 'habilidades' }, ...unicas.map(({ is_hidden, ability: a }) =>
      el('div', {}, el('dt', {}, el('span', { lang: 'en' }, a.nomes[0]?.name ?? titulo(a.name)), is_hidden ? el('small', {}, ' oculta') : null),
        el('dd', { lang: 'en' }, a.textos[0] ? linha(a.textos[0].flavor_text) : '')))));
  }

  // Botão que troca a ficha para outro Pokémon.
  function atalho(j, atual) {
    const b = el('button', { type: 'button', className: 'atalho' }, figura(j), lista[j].titulo);
    if (j === atual) b.setAttribute('aria-current', 'true');
    b.onclick = () => { if (j !== aberto) abrir(j); };
    return b;
  }

  function evolucao(d, atual) {
    const especies = d.especie.evolutionchain?.pokemonspecies ?? [];
    if (especies.length < 2) return secao('Linha evolutiva', el('p', {}, 'Não evolui.'));
    const numero = lista[atual].numero;
    const ramo = s => {
      const filhos = especies.filter(f => f.evolves_from_species_id === s.id);
      const j = s.id === numero ? atual : porId.get(s.id);
      const no = el('div', { className: 'evo' }, j === undefined ? null : atalho(j, atual));
      if (filhos.length) {
        no.append(el('ul', { className: filhos.length > 3 ? 'ramos muitos' : 'ramos' }, ...filhos.map(f =>
          el('li', {}, comoEvolui(f.pokemonevolutions), ramo(f)))));
      }
      return no;
    };
    const raizes = especies.filter(s => !especies.some(o => o.id === s.evolves_from_species_id));
    return secao('Linha evolutiva', ...raizes.map(ramo));
  }

  function comoEvolui(regras) {
    const itens = [...regras].sort((a, b) => !!a.location - !!b.location);
    const textos = [...new Set(itens.map(condicao))];
    const caixa = el('div', { className: 'como' }, el('span', { ariaHidden: 'true', className: 'seta' }), textos[0] ?? 'Condição especial');
    if (textos.length > 1) {
      caixa.append(el('details', {}, el('summary', {}, `ou mais ${textos.length - 1}`), ...textos.slice(1).map(t => el('p', {}, t))));
    }
    return caixa;
  }

  function condicao(r) {
    const nome = o => titulo(o.name), tipo = o => Object.values(TIPOS).find(t => t[1] === o.name)?.[0] ?? nome(o);
    const gatilho = {
      'level-up': r.min_level ? `Nível ${r.min_level}` : 'Subir de nível', trade: 'Troca',
      'use-item': r.item ? `Usar ${nome(r.item)}` : 'Usar item', shed: 'Nível 20 com vaga na equipe e Poké Ball',
      spin: 'Girar segurando um doce', 'tower-of-darkness': 'Treinar na Torre das Trevas', 'tower-of-waters': 'Treinar na Torre das Águas',
      'three-critical-hits': 'Três golpes críticos numa batalha', 'take-damage': 'Sofrer dano', 'recoil-damage': 'Sofrer dano de recuo',
      'use-move': 'Usar um golpe', 'agile-style-move': 'Golpe no estilo ágil', 'strong-style-move': 'Golpe no estilo forte',
      'three-defeated-bisharp': 'Derrotar três Bisharp líderes', 'gimmighoul-coins': 'Juntar 999 moedas de Gimmighoul', 'in-battle-level-up': 'Subir de nível em batalha',
      'meltan-candies': 'Usar 400 doces de Meltan no Pokémon GO', unclassified: 'Condição especial',
    }[r.evolutiontrigger?.name] ?? (r.evolutiontrigger ? titulo(r.evolutiontrigger.name) : 'Condição especial');
    const mais = [
      r.min_happiness && `amizade ${r.min_happiness}`, r.min_affection && `afeição ${r.min_affection}`, r.min_beauty && `beleza ${r.min_beauty}`,
      r.segurando && `segurando ${nome(r.segurando)}`, r.move && `sabendo ${nome(r.move)}`, r.type && `sabendo golpe ${tipo(r.type)}`,
      r.usedmove && `usando ${nome(r.usedmove)}${r.min_move_count ? ` ${r.min_move_count} vezes` : ''}`,
      r.min_steps && `${r.min_steps} passos`, r.min_damage_taken && `após perder ${r.min_damage_taken} PS`,
      r.time_of_day && ({ day: 'de dia', night: 'de noite', dusk: 'ao entardecer', 'full-moon': 'na lua cheia' }[r.time_of_day] ?? r.time_of_day),
      r.gender_id && ({ 1: 'fêmea', 2: 'macho' }[r.gender_id]), r.needs_overworld_rain && 'com chuva', r.turn_upside_down && 'com o console de cabeça para baixo',
      r.relative_physical_stats != null && ({ '1': 'Ataque > Defesa', '0': 'Ataque = Defesa', '-1': 'Ataque < Defesa' }[r.relative_physical_stats]),
      r.equipe && `com ${nome(r.equipe)} na equipe`, r.equipe_tipo && `com um tipo ${tipo(r.equipe_tipo)} na equipe`, r.troca && `por ${nome(r.troca)}`,
      r.location && `em ${nome(r.location)}`, r.region && `em ${nome(r.region)}`,
    ].filter(Boolean);
    const forma = r.forma_de?.form_name || r.forma?.form_name;
    return `${forma ? `${titulo(forma)}: ` : ''}${[gatilho, ...mais].join(', ')}`;
  }

  function formas(d, atual) {
    const outras = d.especie.pokemons.map(p => porId.get(p.id)).filter(j => j !== undefined);
    if (outras.length < 2) return null;
    return secao('Formas', el('div', { className: 'formas' }, ...outras.map(j => atalho(j, atual))));
  }

  function golpes(d, ref) {
    const metodo = g => ref.metodos.get(g.t);
    const jogos = ref.jogos.filter(j => d.golpes.some(g => g.v === j.id)).reverse();
    if (!jogos.length) return secao('Golpes', el('p', {}, 'A PokeAPI não lista golpes para esta forma. Veja a forma principal.'));
    // Começa no jogo já escolhido antes ou no mais recente que tenha golpes por nível e por TM.
    const tem = (j, nome) => d.golpes.some(g => g.v === j.id && metodo(g) === nome);
    const inicial = jogos.find(j => j.id === jogoEscolhido) ?? jogos.find(j => tem(j, 'level-up') && tem(j, 'machine')) ?? jogos[0];
    const seletor = el('select', { id: 'd-jogo' }, ...jogos.map(j => el('option', { value: j.id }, j.titulo)));
    seletor.value = inicial.id;
    const tabelas = el('div', { className: 'tabelas' });
    const mostrar = () => {
      const v = +seletor.value, grupos = { 'Por nível': [], 'Por TM': [], 'Por ovo': [], 'Por tutor': [], Outros: [] };
      for (const g of d.golpes) {
        if (g.v !== v) continue;
        const qual = { 'level-up': 'Por nível', machine: 'Por TM', egg: 'Por ovo', tutor: 'Por tutor' }[metodo(g)] ?? 'Outros';
        const como = qual === 'Por nível' ? (g.l ? `${g.l}` : 'Evolução')
          : qual === 'Por TM' ? (ref.maquinas.get(`${v}:${g.m}`) ?? ['TM']).join(', ')
          : qual === 'Outros' ? titulo(metodo(g) ?? '') : null;
        grupos[qual].push({ como, ...ref.golpes.get(g.m) });
      }
      grupos['Por TM'].sort((a, b) => a.como.localeCompare(b.como, 'en', { numeric: true }));
      tabelas.replaceChildren(...Object.entries(grupos)
        .filter(([nome, l]) => l.length || nome === 'Por nível' || nome === 'Por TM')
        .map(([nome, l]) => tabela(nome, l)));
    };
    seletor.onchange = () => { jogoEscolhido = +seletor.value; mostrar(); };
    mostrar();
    return secao('Golpes', el('p', { className: 'jogo' }, el('label', { htmlFor: 'd-jogo' }, 'Jogo'), seletor),
      tabelas, el('p', { className: 'nota' }, 'Poder, precisão e PP são os valores mais recentes do golpe.'));
  }

  function tabela(nome, l) {
    const cabeca = el('h4', {}, `${nome} `, el('small', {}, `${l.length}`));
    if (!l.length) return el('div', {}, cabeca, el('p', {}, 'Nenhum neste jogo.'));
    const como = { 'Por nível': 'Nível', 'Por TM': 'TM', Outros: 'Como' }[nome];
    const titulos = [...(como ? [como] : []), 'Golpe', 'Tipo', 'Classe', 'Poder', 'Prec.', 'PP'];
    return el('div', {}, cabeca, el('div', { className: 'rola' }, el('table', {},
      el('thead', {}, el('tr', {}, ...titulos.map(t => el('th', { scope: 'col' }, t)))),
      el('tbody', {}, ...l.map(g => el('tr', {}, como ? el('td', {}, g.como) : null,
        el('td', { lang: 'en' }, g.titulo), el('td', {}, TIPOS[g.type_id] ? chip(g.type_id) : '—'), el('td', {}, CLASSES[g.classe] ?? '—'),
        ...[g.power, g.accuracy, g.pp].map(v => el('td', {}, v == null ? '—' : `${v}`))))))));
  }

  function sprites(d) {
    const grupos = new Map([['Principais', []], ['Arte e 3D', []]]);
    const andar = (o, caminho) => {
      for (const [k, v] of Object.entries(o)) {
        if (v && typeof v === 'object') { andar(v, [...caminho, k]); continue; }
        if (!v) continue;
        // Os jogos antigos têm o mesmo desenho com e sem fundo branco: fica só o sem fundo.
        const semFundo = k.includes('transparent') ? k : k === 'front_gbc' || k === 'back_gbc' ? k.replace('gbc', 'transparent')
          : k.endsWith('_gray') ? k.replace('_gray', '_transparent_gray') : `${k.replace('_default', '')}_transparent`;
        if (k !== semFundo && o[semFundo]) continue;
        const ger = caminho.find(c => c.startsWith('generation-'));
        const grupo = ger ? `Geração ${ger.slice(11).toUpperCase()}` : caminho.length ? 'Arte e 3D' : 'Principais';
        const fonte = caminho.filter(c => c !== 'other' && c !== 'versions' && c !== ger && !(c in VARIACOES));
        const partes = [...k.split('_'), ...caminho.filter(c => c in VARIACOES)].map(x => VARIACOES[x]).filter(Boolean);
        const origem = fonte.map(c => FONTES[c] ?? titulo(c)).join(', ');
        if (!grupos.has(grupo)) grupos.set(grupo, []);
        // Dentro de cada jogo: frente antes de costas, e as variações por último.
        const peso = ['back', 'female', 'shiny', 'animated', 'gray', 'icons']
          .reduce((soma, x, j) => soma + (k.includes(x) || caminho.includes(x) ? 1 << j : 0), 0);
        grupos.get(grupo).push({ url: v, origem, variacao: partes.join(', '), peso });
      }
    };
    andar(d.pokemonsprites[0]?.sprites ?? {}, []);
    const romanos = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
    const ordem = ([nome]) => romanos.indexOf(nome.replace('Geração ', ''));
    const cheios = [...grupos].filter(([, l]) => l.length).sort((a, b) => ordem(a) - ordem(b));
    if (!cheios.length) return null;
    for (const [, l] of cheios) {
      const vez = new Map();
      for (const s of l) if (!vez.has(s.origem)) vez.set(s.origem, vez.size);
      l.sort((a, b) => vez.get(a.origem) - vez.get(b.origem) || a.peso - b.peso);
    }
    return secao('Sprites', ...cheios.map(([nome, l]) => el('div', {}, el('h4', {}, `${nome} `, el('small', {}, `${l.length}`)),
      el('div', { className: 'sprites' }, ...l.map(quadroSprite)))));
  }

  function quadroSprite({ url, origem, variacao }) {
    const img = el('img', { alt: `${variacao}${origem ? `, ${origem}` : ''}`, loading: 'lazy', decoding: 'async', crossOrigin: 'anonymous' });
    const caixa = el('div', { className: 'moldura' }, img);
    img.onload = () => enquadrar(img);
    img.onerror = () => caixa.replaceChildren('Sem imagem');
    img.src = url;
    return el('figure', {}, caixa, el('figcaption', {}, variacao, origem ? el('small', {}, origem) : null));
  }

  // Cada jogo deixa uma margem diferente em volta do desenho. Medindo o desenho e ampliando só ele,
  // todos aparecem do mesmo tamanho. É um transform na própria imagem, para os GIFs seguirem animados.
  const regua = new OffscreenCanvas(128, 128).getContext('2d', { willReadFrequently: true });
  function enquadrar(img) {
    const w = img.naturalWidth || 128, h = img.naturalHeight || 128, e = Math.min(1, 128 / Math.max(w, h));
    const lw = Math.max(1, Math.round(w * e)), lh = Math.max(1, Math.round(h * e));
    regua.clearRect(0, 0, 128, 128);
    regua.drawImage(img, 0, 0, lw, lh);
    const px = regua.getImageData(0, 0, lw, lh).data;
    let x0 = lw, y0 = lh, x1 = -1, y1 = -1;
    for (let k = 3; k < px.length; k += 4) {
      if (px[k] < 24) continue;
      const x = (k >> 2) % lw, y = (k >> 2) / lw | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 >= 0) {
      const lado = img.parentElement.clientWidth, z = lado / (Math.max(x1 - x0, y1 - y0) + 1);
      img.style.width = `${lw * z}px`; img.style.height = `${lh * z}px`;
      img.style.translate = `${lado / 2 - (x0 + x1 + 1) / 2 * z}px ${lado / 2 - (y0 + y1 + 1) / 2 * z}px`;
    }
    if (Math.max(w, h) <= 200) img.style.imageRendering = 'pixelated';
    img.classList.add('pronta');
  }

  janela.addEventListener('close', () => { aberto = -1; som?.pause(); });
  return { abrir };
}
