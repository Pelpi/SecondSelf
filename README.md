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
**Fase 1 (fondamenta) completata** — più le funzioni essenziali di gestione documenti anticipate dalla Fase 2.
Grafo della conoscenza, assistente AI, importazione ed export di contesto arrivano nella Fase 3;
backup automatici e ripristino nella Fase 4. Vedi la [roadmap](docs/ROADMAP.md).

## Struttura del progetto
```
second-self/
├─ start.bat / start.sh      avvio con un comando
├─ .env.example              percorsi e opzioni (copiare in .env)
├─ backend/                  Python · FastAPI · SQLite FTS5
│  ├─ app/
│  │  ├─ main.py             API REST + serve l'interfaccia + controllo modifiche esterne
│  │  ├─ knowledge.py        motore: crea/modifica/cestina, storico, concorrenza
│  │  ├─ storage.py          file Markdown/YAML, scritture atomiche
│  │  ├─ indexer.py          indice SQLite + ricerca full-text
│  │  ├─ vault_init.py       struttura cartelle, documenti di sistema, modelli, profilo iniziale
│  │  ├─ schema.py           tipi, stati, livelli di certezza
│  │  └─ config.py           percorsi (vault sincronizzata vs stato locale)
│  └─ tests/
├─ frontend/                 React · TypeScript · Vite · Tailwind
└─ docs/
```
