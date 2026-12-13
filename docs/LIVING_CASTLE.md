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

## 3. Milestone (tutte completate)
| # | Contenuto | File principali |
|---|---|---|
| 1 | Ambiente: fiume che scorre e cascata sul bordo del diorama (shader), vento su chiome e bandiere, fumo dal comignolo, lanterne con luce reale alla porta, finestre accese di notte; mattino, giorno, tramonto, notte con luna e stelle; stagioni; sereno, nuvole, pioggia, temporale con lampi, nebbia, neve; uccelli nei giorni sereni | `lib/environment.ts`, `three/Atmosphere.tsx`, `three/Castle3D.tsx`, `components/EnvControl.tsx` |
| 2 | Abitanti visibili davanti al castello, con lo stato reale dei job; figure low-poly per ruolo con pose (cammina, legge, scrive, studia mappe, parla, riposa) | `three/Figures.tsx`, `three/Inhabitants.tsx` |
| 3 | Agenti: definizioni, prompt, permessi, coda persistente (QUEUED, RUNNING, COMPLETED, NEEDS_REVIEW, FAILED, CANCELLED), retry, timeout, ripresa, registro, quartiere degli abitanti | `app/residents/*`, `pages/Residents.tsx` |
| 4 | Consiglio quotidiano (tavola 3D), Scoperte, Bacheca del Cortile, Bacheca delle Ricerche, Cronache con export | `app/residents/council.py`, `pages/Council.tsx`, `pages/Board.tsx`, `pages/Chronicles.tsx` |
| 5 | Giardino della Conoscenza con criteri espliciti (3D ed elenco) | `app/residents/garden.py`, `pages/Garden.tsx`, `three/Garden3D.tsx` |
| 6 | Osservatorio | `app/residents/observatory.py`, `pages/Observatory.tsx` |
| 7 | Qualità (Automatica, Alta, Bilanciata, Prestazioni), vista 2D, test, documentazione | — |

## 4. Dati
Tutto ciò che è prodotto dagli abitanti vive nella cartella di **stato** del dispositivo
(`residents.db`), come chat e proposte AI: è derivato e non viene sincronizzato. Le cronache possono
essere archiviate nella vault come documento (azione esplicita) o esportate in Markdown/PDF.
Nessuno schema esistente è modificato.

## 5. Come si usa
- **Il Consiglio del Giorno** (`/council`): per impostazione si prepara la prima volta che apri SELF
  CASTLE nella giornata (o la mattina/la sera, o solo a mano: *Quartiere degli abitanti → Impostazioni*).
  Ogni specialista esegue il suo compito come job registrato; Callimaco raccoglie. Un rapporto per
  giorno, conservato: riaprirlo non lo rigenera.
- **La Bacheca del Cortile** (`/board`, campanella in alto): scoperte, riscoperte, opportunità,
  collegamenti e proposte. Ognuna dice perché, chi l'ha generata, da quali documenti, cosa è noto e
  cosa è ipotesi, e il prossimo passo. Azioni: accetta, rifiuta, approfondisci, rendi attività,
  collega a un progetto, archivia. Nessuna notifica duplicata (impronta per contenuto).
- **La Bacheca delle Ricerche** (`/quests`): suggerimenti facoltativi e motivati, senza punti.
- **La Sala delle Cronache** (`/chronicles`): cronache del giorno, della settimana e del mese, solo da
  eventi registrati; esporta in Markdown, stampa in PDF, archivia nella vault (azione esplicita).
- **Il Giardino** (`/garden`) e **l'Osservatorio** (`/observatory`): osservazione, nessuna modifica.
- **Parlare con un abitante**: dalla pagina di Callimaco, "Parla con"; la risposta mostra sempre chi
  risponde e se la domanda è stata affidata da Callimaco.
- **Ambiente del castello**: pulsante in alto a destra nella home. Ora, stagione e meteo automatici
  o fissati; animazioni complete, ridotte o nessuna; qualità; vista 2D.

## 6. Comportamenti garantiti (verificati dai test)
- Senza modello configurato il Consiglio è comunque completo (parte deterministica) e non inventa sintesi.
- Se Ollama non risponde o va in timeout, il job conserva i risultati deterministici e lo dice
  (`model.unavailable` nel registro) invece di fallire.
- Il lavoro programmato non usa mai provider esterni; la Torre Personale è esclusa salvo consenso nelle impostazioni.
- Proposte del modello senza citazioni valide vengono scartate.
- Coda persistente: i job interrotti riprendono al riavvio; deduplica; annullamento; 3 tentativi.
- Le esecuzioni perse (mattino, sera, settimana, mese) vengono recuperate al primo avvio utile.

## 7. Limiti noti
- Gli abitanti lavorano **solo mentre SELF CASTLE è aperto**: nessun servizio di sistema viene installato.
- Gli abitanti sono visibili nella piazza davanti al castello (il cortile interno è nascosto dalle
  mura nell'inquadratura abituale); non entrano ancora negli interni 3D.
- Il meteo è decorativo e generato localmente: non corrisponde al meteo reale.
- La qualità della parte "semantica" dipende dal modello locale (consigliato `qwen3.5:4b`); con un
  modello piccolo le sintesi sono brevi e prudenti.
- La cronaca in PDF usa la stampa del browser (nessuna dipendenza aggiuntiva).
