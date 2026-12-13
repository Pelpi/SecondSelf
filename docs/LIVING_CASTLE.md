# THE LIVING CASTLE — abitanti, agenti e scoperte quotidiane

Estensione di SELF CASTLE (stesso backend, stessa vault, stesso indice, stesso Ollama). Questo
documento contiene l'audit tecnico, il piano per milestone e, a lavoro finito, cosa è stato fatto e
cosa no.

## 1. Audit tecnico (stato di partenza)
| Area | Cosa c'è | Come viene riusato |
|---|---|---|
| Backend | FastAPI (`backend/app/main.py`), `Runtime` con watcher a polling | nuovo modulo `app/residents/` agganciato al `Runtime`; un solo thread di lavoro |
| Vault | Markdown + YAML, canonica; `00_SYSTEM/castle.json` per gli edifici | invariata; le cronache si archiviano come documenti solo se lo chiedi |
| Indice | SQLite FTS5 derivato: documenti, tag, link, `activity` (dai sidecar di `_history`), `access` | fonte deterministica di conteggi, cronologie, aree, grafo |
| AI | `AI.complete()` unico punto di chiamata con privacy e audit; `Librarian` (RAG con verifica delle citazioni); `Operations`, `Relations`, `Maintenance`, `MemoryEngine` | gli agenti **non** hanno un modello proprio: usano `AI.complete()`/`Librarian` con prompt di ruolo; le analisi deterministiche riusano `Maintenance`, `Relations` |
| Ollama | API nativa, `think` false, `num_ctx` 4096, `num_predict` 1024, temperatura 0.3, `keep_alive` 5m, semaforo `max_concurrency` = 1 | resta il solo motore; la coda degli abitanti si aggiunge sopra il semaforo |
| Proposte | tabella `candidates` (memorie, relazioni, catalogazione) con revisione | le proposte degli agenti che toccano dati passano da qui (es. relazioni) |
| Audit | tabella `audit` in `ai.db` (solo id e note tecniche, mai testo) | ogni chiamata degli agenti finisce qui; in più il registro degli abitanti |
| Castello 3D | `Castle3D.tsx` (esterno), `Interior3D.tsx` (stanze), fallback SVG, `useActive` sospende il render fuori vista | esteso, non sostituito |
| Navigazione | menu a scomparsa, palette comandi, briciole, route lazy | nuove sezioni aggiunte allo stesso sistema |
| Notifiche | solo toast: non esiste un centro notifiche | la Bacheca diventa il centro notifiche (campanella in alto), senza duplicati |
| Pianificazione | nessuna attività programmata | scheduler locale, spento per l'AI finché non lo attivi |
| MCP/Ponte | `ContextBridge` (pacchetti di contesto verso altri assistenti) | invariato |

## 2. Principi
1. **Animazione ≠ lavoro.** Un abitante appare al lavoro solo se esiste un job `RUNNING` a suo nome;
   il tooltip mostra il job (id, descrizione) oppure "nessun compito in corso".
2. **Un solo modello.** Tutti gli agenti condividono il modello assegnato in *Impostazioni AI*
   (consigliato `qwen3.5:4b` su Ollama). Un job alla volta; le domande dirette hanno la precedenza.
3. **Prima il codice deterministico.** Conteggi, duplicati, cronologie, aree, grafo, candidati di
   collegamento: tutto in Python. Il modello serve solo per sintesi, interpretazione e proposte, e le
   sue citazioni vengono verificate come per Callimaco.
4. **Proposte, mai decisioni.** Nessun agente scrive nella vault: produce proposte sulla Bacheca o
   nella revisione già esistente. Accettare è un'azione tua, registrata.
5. **Poco e buono.** Un limite giornaliero di scoperte (predefinito 3) e una soglia: se non c'è nulla
   di valido, il Consiglio lo dice.
6. **Locale.** Nessun servizio esterno; gli agenti in background usano solo provider locali; edifici
   privati e Torre Personale restano protetti come prima.

## 3. Milestone
| # | Contenuto | File principali |
|---|---|---|
| 1 | Ambiente: acqua animata con cascata, vento (bandiere, alberi, erba, fiori), fumo, torce e lanterne, finestre, ciclo giorno-notte (mattina, giorno, tramonto, notte), stagioni e meteo locali, dettagli architettonici (cortile, fontana, pontile, giardini) | `three/environment.ts`, `three/Ambient.tsx`, `Castle3D.tsx` |
| 2 | Abitanti visibili: figure low-poly per ruolo, animazioni a stati, percorsi a waypoint, stati legati ai job reali, presenza nelle stanze, Alloggi degli abitanti | `three/Residents.tsx`, `pages/Residents.tsx` |
| 3 | Agenti: definizioni, prompt, permessi, coda persistente (QUEUED, RUNNING, COMPLETED, NEEDS_REVIEW, FAILED, CANCELLED), retry, timeout, ripresa, registro | `app/residents/*` |
| 4 | Consiglio quotidiano, Scoperte, Bacheca, Bacheca delle attività, Cronache | `app/residents/council.py`, pagine relative |
| 5 | Giardino della Conoscenza con criteri espliciti | `app/residents/garden.py`, `three/Garden3D.tsx` |
| 6 | Osservatorio e Sala delle Cronache | `pages/Observatory.tsx`, `pages/Chronicles.tsx` |
| 7 | Qualità (Alta, Bilanciata, Prestazioni), test, documentazione | — |

## 4. Dati
Tutto ciò che è prodotto dagli abitanti vive nella cartella di **stato** del dispositivo
(`residents.db`), come chat e proposte AI: è derivato e non viene sincronizzato. Le cronache possono
essere archiviate nella vault come documento (azione esplicita) o esportate in Markdown/PDF.
Nessuno schema esistente è modificato.
