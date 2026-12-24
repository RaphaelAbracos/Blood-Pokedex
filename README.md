<p align="center">
  <img src="docs/logo.svg" alt="Blood Pokédex" width="640">
</p>

<p align="center">
  Todos os 1351 Pokémon flutuando em bolhas em volta de uma busca.<br>
  Servidor e física escritos em <a href="https://github.com/anomalyco/blood">Blood</a>.
</p>

![Página inicial no tema escuro, com a busca no centro e as bolhas em volta](docs/imagens/inicio-escuro.webp)

## O que é

Uma Pokédex de página única. A barra de busca fica no centro e cada Pokémon da [PokeAPI](https://pokeapi.co), formas alternativas incluídas, flutua numa bolha em pixel art. As bolhas colidem entre si, desviam da barra e mudam de lugar a cada recarga.

- **Busca** por nome, número ou tipo. Os achados crescem e se juntam em volta da barra.
- **Zoom** do conjunto inteiro até uma bolha de perto.
- **Card** com tipos, medidas e stats, que pode ser arrastado pela tela.
- **Ficha completa** com dano recebido, habilidades, linha evolutiva, formas, golpes por nível e por TM em cada jogo, todos os sprites e o grito.
- **Dois temas**, conforme o sistema: Poké Ball no claro, Ultra Ball no escuro.

## Imagens

| Busca por tipo | Card do Pokémon |
|---|---|
| ![Busca por fogo, com 109 achados em volta da barra](docs/imagens/busca.webp) | ![Card do Umbreon ao lado das bolhas](docs/imagens/card.webp) |

| Ficha completa | Golpes por nível e por TM |
|---|---|
| ![Ficha completa do Umbreon com dados, stats e dano recebido](docs/imagens/ficha.webp) | ![Tabelas de golpes do Umbreon](docs/imagens/golpes.webp) |

| Tema claro | Zoom todo afastado |
|---|---|
| ![Página inicial no tema claro](docs/imagens/inicio-claro.webp) | ![Os 1351 Pokémon na mesma tela](docs/imagens/todos.webp) |

## Como executar

O projeto foi feito e testado no Windows 11 com Blood 0.0.21.

### 1. Instale os requisitos

- [Blood](https://github.com/anomalyco/blood/releases), com o comando `blood` no `PATH`.
- Clang 16 ou mais novo, com `lld-link` e `wasm-ld` (vêm no instalador do LLVM).
- Build Tools do MSVC para C++ e o Windows SDK.
- Um navegador com WebGL2.

### 2. Compile

Na raiz do projeto:

```powershell
.\construir.ps1
```

O script gera `web/bolhas.wasm` (a física) e `build/pokedex.exe` (o servidor).

Se o Windows bloquear a execução de scripts, use:

```powershell
powershell -ExecutionPolicy Bypass -File .\construir.ps1
```

### 3. Rode

```powershell
.\build\pokedex.exe
```

Abra <http://127.0.0.1:8080>.

A primeira partida precisa de internet e leva cerca de 40 s, porque consulta a PokeAPI e baixa os sprites. As seguintes leem tudo da pasta `dados/`.

| Opção | Comando |
|---|---|
| Usar outra porta | `.\build\pokedex.exe 9000` |
| Refazer o catálogo e apagar as fichas guardadas | `.\build\pokedex.exe --atualizar` |

O servidor lê a pasta `web/` só na partida. Depois de mudar um arquivo dela, reinicie-o.

## Testes

```powershell
blood test bolhas
```

```powershell
blood test servidor
```

## Limitações

- Nomes de golpes, itens e habilidades e as descrições aparecem em inglês, como vêm da PokeAPI.
- O TLS da Blood ainda é pré-alfa e não auditado. Aqui ele só lê dados públicos; não o use para nada sensível.

## Créditos

Dados, sprites e sons da [PokeAPI](https://pokeapi.co). Pokémon e os nomes dos personagens são marcas da Nintendo, Creatures Inc. e GAME FREAK. Este é um projeto de fã, sem vínculo com essas empresas.
