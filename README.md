# SECOND SELF

Memoria digitale personale, privata e *local-first*: un sistema di gestione della conoscenza che
costruisce, nel tempo, una rappresentazione strutturata e ricercabile di chi sei, cosa sai, cosa
hai fatto e cosa vuoi fare.

> I dati appartengono all'utente. L'AI è sostituibile. La base di conoscenza è permanente.

- **Tutto in Markdown + YAML**: leggibile senza l'app, con qualsiasi editor (anche Obsidian).
- **Locale**: gira sul tuo computer, su `127.0.0.1`. Nessun account, nessuna telemetria, nessun cloud obbligatorio.
- **Due computer**: progettato per Syncthing (indice locale per dispositivo, rilevamento conflitti, nessuna sovrascrittura silenziosa).
- **Niente si perde**: ogni modifica salva la versione precedente; eliminare = spostare nel cestino della vault.
- **Provenienza esplicita**: ogni informazione dice se è confermata, estratta, interpretata da un'AI, da verificare o superata.

## Avvio rapido (Windows)
Requisiti: Python 3.11+ e (solo la prima volta) Node.js LTS. Poi doppio clic su **`start.bat`**.
Dettagli: [docs/SETUP.md](docs/SETUP.md).

## Documentazione
| | |
|---|---|
| [docs/SETUP.md](docs/SETUP.md) | Installazione, collegamento desktop, dove stanno i dati, sviluppo, test |
| [docs/SYNCTHING.md](docs/SYNCTHING.md) | Configurare la sincronizzazione tra PC fisso e portatile |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Architettura, rischi individuati e decisioni (EN) |
| [docs/KNOWLEDGE_SCHEMA.md](docs/KNOWLEDGE_SCHEMA.md) | Schema dei documenti (EN) |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Fasi, milestone, MVP e stato attuale (EN) |

## Stato
**Fase 1 (fondamenta) e Fase 2 (gestione della conoscenza) completate.**
Assistente AI ed export di contesto arrivano nella Fase 3; backup automatici e ripristino nella Fase 4.
Vedi la [roadmap](docs/ROADMAP.md), che elenca anche ciò che non è ancora fatto.

## Cosa fa oggi
- **Documenti**: crea, modifica (Markdown con anteprima affiancata e barra di formattazione), duplica,
  archivia/ripristina, sposta nel cestino. Tipo, categoria, tag, stato, certezza, data dell'evento e
  relazioni si modificano dal pannello laterale. Ogni tipo ha icona e colore propri.
- **Libreria**: tutta la conoscenza per categoria, tipo, tag, data di modifica/creazione, preferiti e
  archiviati; griglia o elenco, ordinamento, filtri multipli con conteggi, caricamento progressivo.
- **Ricerca** (Ctrl+K o `/search`): full-text su titoli, testo, tag e metadati, accenti ignorati,
  parole evidenziate, filtri per tipo/categoria/tag/date, documenti collegati, ricerche recenti.
- **Inbox**: cattura rapida (nota, idea, link, decisione, informazione…), stati di revisione,
  conversione in documento permanente. Niente viene scartato in silenzio.
- **Progetti**: stato, priorità, date, obiettivo, attività e milestone (checklist cliccabili),
  avanzamento, scadenze, conoscenza collegata.
- **Relazioni e grafo**: collegamenti tipizzati (fa parte di, supporta, contraddice, ispirato da…),
  backlink, grafo interattivo con filtri ed evidenziazione dei vicini.
- **Importazione offline**: `.md .txt .pdf .docx .json .csv` con anteprima e metadati modificabili;
  gli originali vanno in `99_ASSETS/`, i duplicati vengono riconosciuti. Nessuna AI coinvolta.
- **Dashboard**: metriche, riprendi da dove eri rimasto, progetti attivi e da rivedere, recenti,
  preferiti, inbox, attività.
- **Primi passi** (facoltativo): bozze iniziali da confermare, create solo se le scegli tu.

## Struttura del progetto
```
second-self/
├─ start.bat / start.sh      avvio con un comando
├─ .env.example              percorsi e opzioni (copiare in .env)
├─ backend/                  Python · FastAPI · SQLite FTS5
│  ├─ app/
│  │  ├─ main.py             API REST + serve l'interfaccia + controllo modifiche esterne
│  │  ├─ knowledge.py        motore: documenti, relazioni, inbox, attività, storico, concorrenza
│  │  ├─ importer.py         importazione offline (anteprima → conferma), allegati, duplicati
│  │  ├─ storage.py          file Markdown/YAML, scritture atomiche
│  │  ├─ indexer.py          indice SQLite + ricerca full-text, libreria, grafo, attività
│  │  ├─ vault_init.py       struttura cartelle, documenti di sistema, modelli, bozze facoltative
│  │  ├─ schema.py           tipi, stati, priorità, tipi di relazione, livelli di certezza
│  │  └─ config.py           percorsi (vault sincronizzata vs stato locale)
│  └─ tests/                 test_core.py (fondamenta) · test_phase2.py (gestione conoscenza)
├─ frontend/                 React · TypeScript · Vite · Tailwind · React Flow
│  └─ src/
│     ├─ pages/              Dashboard, Library, Search, Inbox, Projects, Graph, Import,
│     │                      Onboarding, Document, Identity, Timeline, Settings
│     ├─ components/         Sidebar, CommandPalette, QuickCapture, Markdown, NewDocDialog, ui
│     └─ lib/                api (client tipizzato), i18n (italiano), types, utils
└─ docs/
```
