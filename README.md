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
**Fase 1 (fondamenta) e Fase 2 (gestione della conoscenza, con la nuova identità visiva) completate.**
Assistente AI ed export di contesto arrivano nella Fase 3; backup automatici e ripristino nella Fase 4.
Vedi la [roadmap](docs/ROADMAP.md), che elenca anche ciò che non è ancora fatto.

## Cosa fa oggi
L'interfaccia è pensata come **la biblioteca di una persona**: i tipi di documento sono raccolti in
sei *sale* (Laboratorio, Sala delle Idee, Sala di Lettura, Collezione Personale, Cronaca, Archivio).
Le sale sono solo un modo di guardare: tipi, cartelle e file restano quelli di sempre.

- **Ingresso** (dashboard): una frase che riassume lo stato reale della vault, le azioni principali,
  le sale con i loro volumi e, al centro, una rotonda 3D che mostra un volume per documento e un
  arco per ogni collegamento tra sale. Senza WebGL (o con risparmio energetico) la stessa scena è
  disegnata in SVG.
- **Documenti**: modalità lettura (tipografia editoriale, indice dei titoli, "chi cita questo
  documento", "sullo stesso scaffale"), modifica e *Concentrazione* senza distrazioni (Esc per uscire).
  Crea, modifica (Markdown con anteprima e barra di formattazione), duplica, archivia/ripristina,
  sposta nel cestino. Tipo, categoria, tag, stato, certezza, data dell'evento e relazioni si
  modificano dalla scheda laterale.
- **Libreria**: in evidenza e riaperti di recente; vista *griglia*, *elenco*, *collezione* (dorsi
  sullo scaffale) e *cronologia*; viste per categoria, tipo, tag, data, preferiti, archiviati;
  filtri multipli con conteggi (anche per certezza), ordinamento, caricamento progressivo.
- **Ricerca** (Ctrl+K o `/search`): full-text su titoli, testo, tag e metadati, accenti ignorati,
  parole evidenziate, filtri per tipo/categoria/tag/date, documenti collegati, ricerche recenti.
- **Annota un pensiero** (Ctrl+J, sempre disponibile): finisce nell'Inbox così com'è.
- **Inbox**: tipi di cattura, stati di revisione, conversione in documento permanente.
  Niente viene scartato in silenzio.
- **Progetti**: stato, priorità, date, obiettivo, attività e milestone (checklist cliccabili),
  avanzamento, scadenze, conoscenza collegata.
- **Grafo** in due modi: *Piano* (2D, React Flow) e *Spazio* (3D, raggruppato per sala; i nodi più
  collegati restano etichettati). Lo Spazio compare solo se il browser supporta WebGL.
- **Cronaca**: i documenti nel tempo, per data dell'evento, di annotazione o di modifica.
- **Importazione offline**: `.md .txt .pdf .docx .json .csv` con anteprima e metadati modificabili;
  gli originali vanno in `99_ASSETS/`, i duplicati vengono riconosciuti. Nessuna AI coinvolta.
- **Primi passi** (facoltativo): bozze iniziali da confermare, create solo se le scegli tu.
- Tema scuro e chiaro, notifiche discrete, animazioni che rispettano *riduci movimento*.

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
├─ frontend/                 React · TypeScript · Vite · Tailwind · React Flow · three.js
│  └─ src/
│     ├─ pages/              Dashboard, Library, Search, Inbox, Projects, Graph, Import,
│     │                      Onboarding, Document, Identity, Timeline, Settings
│     ├─ components/         Sidebar, TopBar, CommandPalette, CaptureDialog, Volume, Markdown, ui…
│     ├─ three/              KnowledgeCore (rotonda dell'Ingresso), Graph3D (caricati solo se servono)
│     └─ lib/                api (client tipizzato), i18n (italiano), rooms (le sale), toast, types
└─ docs/
```
