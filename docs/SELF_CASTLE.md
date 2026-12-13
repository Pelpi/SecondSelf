# SELF CASTLE — dal Second Self al castello della conoscenza

SELF CASTLE è **la stessa applicazione** di SECOND SELF con una nuova identità e nuove funzioni.
Backend, database, vault Markdown, importatore, RAG e integrazione con Ollama restano quelli di
prima; nessun dato è stato spostato, rinominato o ricreato.

## 1. Analisi (cosa c'era e cosa è stato toccato)
| Area | Prima | Ora |
|---|---|---|
| Backend FastAPI | API documenti, ricerca, import, AI | stesse API + `/api/towers`, `/api/import/pending`, `/api/import/formats`, `/api/import/{token}/classify` |
| Indice SQLite | FTS5, derivato | stessa struttura + colonne `tower`, `tower_origin` (versione indice 7: si ricostruisce da solo dai file) |
| Vault | Markdown + YAML | invariata; nuovi campi **facoltativi** `tower`, `original_path`, `media` |
| AI | provider, privacy, Callimaco/Bibliotecario | invariata nel funzionamento; in più protezione Torre Personale, parametri Ollama, limite di concorrenza |
| Interfaccia | "Grande Biblioteca" | castello 3D, quattro torri, Camera d'Ingresso, Callimaco, menu a scomparsa |

**Identificativi tecnici mantenuti** (per non rompere installazioni e sincronizzazione):
cartella vault `~/SECOND-SELF`, cartella di stato `SecondSelf`, variabili `SECOND_SELF_*`,
servizio del portachiavi `second-self`, chiavi `ss-*` nel browser.

**Migrazione**: nessuna sui file. L'indice è derivato e viene ricostruito automaticamente al primo
avvio (cambio di versione); per tornare indietro basta la versione precedente dell'app, che
ricostruisce a sua volta il proprio indice. I campi nuovi nel frontmatter vengono ignorati dalle
versioni precedenti.

## 2. Mappa delle sezioni
| Sezione | Percorso | Origine |
|---|---|---|
| Il Castello | `/` | ex Ingresso |
| Le quattro torri | `/tower/cultura`, `/lavoro`, `/creativita`, `/personale` | nuovo |
| Il Grande Archivio | `/library` | Libreria (+ filtro torre) |
| La Camera d'Ingresso | `/import` | Importa (+ cartelle, ZIP, nuovi formati) |
| Callimaco | `/assistant` | Scrittoio del Bibliotecario |
| Il Grafo della Conoscenza | `/graph` | Grafo |
| Le Cronache | `/timeline` | Cronologia |
| Il Laboratorio | `/projects` | Progetti |
| Le altre sale | Inbox, Ricerca, Sale, Memorie, Messaggeri, Restauro | invariate, nel menu |
| Impostazioni | `/settings`, `/ai` | + generazione locale e protezione Torre Personale |

## 3. Torri: come viene scelta la torre
1. `tower:` esplicito nel frontmatter (scelto da te, anche dalla scheda del documento);
2. sezione della vault (`03_KNOWLEDGE` → Cultura, `06_PROFESSIONAL` → Lavoro, `05_CREATIVE` → Creatività,
   identità/esperienze/obiettivi/preferenze/decisioni/relazioni/diario → Personale);
3. parole di categoria, tag e titolo;
4. tipo del documento;
5. altrimenti Cultura.
Il motivo è sempre visibile (`tower_origin`). Nessun file viene spostato.

## 4. AI locale
- Nessun modello viene scaricato o cambiato automaticamente; nessun fallback verso il cloud.
- Parametri per Ollama in *Impostazioni AI* (vuoti = valori del modello). Per Windows 11 con
  RTX 3060 12 GB e 16 GB di RAM: modello 7-8B quantizzato Q4, contesto fino a 8192, una richiesta alla volta.
- La Torre Personale non viene mai inviata a provider esterni finché la protezione è attiva (predefinito).
- Senza Ollama tutto ciò che non richiede AI funziona: archivio, ricerca, importazione, grafo, torri.
- Callimaco classifica le fonti in *Confermato*, *Estratto*, *Interpretazione AI*, *Ipotesi*;
  un documento senza certezza dichiarata è mostrato come tale, mai come confermato.

## 5. Riferimento visivo
L'immagine di riferimento (castello low-poly isometrico, rocce rosate a terrazze, fiume turchese,
alberi color crema, tetti conici arancioni) è arrivata a lavoro in corso e la scena della home è
stata ricostruita su di essa. È una scena originale costruita con primitive three.js, non una copia.

## 6. Limiti noti
- Niente trascrizione di audio/video; OCR solo con Tesseract e `pytesseract` installati.
- Nessun installer: si avvia con `start.bat` (Python richiesto); finestra nativa con `pywebview` facoltativo.
- I repository Git si importano come cartelle di file (la cronologia non viene letta; `.git` è saltata).
- Il parser XML della libreria standard di Python è usato per XLSX/SVG: non risolve entità esterne
  e Python 3.13 limita l'espansione delle entità; non è stata aggiunta `defusedxml`.
- Backup automatici: ancora nella Fase 4.
