# Installazione e avvio

## Requisiti
- **Python 3.11 o superiore** — <https://www.python.org/downloads/> (su Windows spunta *Add python.exe to PATH*).
- **Node.js LTS** — <https://nodejs.org/> — serve solo la prima volta, per compilare l'interfaccia.

## Avvio (Windows)
1. Scarica o clona la cartella `second-self` dove preferisci (es. `C:\Programmi-Personali\second-self`).
2. Doppio clic su **`start.bat`**.
   - Il primo avvio richiede qualche minuto: crea l'ambiente Python e compila l'interfaccia.
   - Poi si apre la **finestra di SELF CASTLE**: con `pywebview` installato
     (`backend\.venv\Scripts\pip install pywebview`, facoltativo) è una finestra nativa;
     altrimenti una finestra "app" di Edge o Chrome; in mancanza di entrambi, il browser.
   - Se l'app è già aperta, un secondo avvio riapre solo la finestra.
   - Se in *Impostazioni AI* è configurato Ollama locale e non è in esecuzione, viene avviato
     (`ollama serve`) e fermato alla chiusura. Con `start.bat` nessun modello viene scaricato o cambiato.
3. Per chiudere: chiudi la finestra dell'app (o Ctrl+C nel terminale): il server si ferma in modo
   ordinato. `start.bat browser` usa una scheda del browser invece della finestra.

Dopo aver aggiornato il codice: `start.bat update` (reinstalla e ricompila).

Linux/macOS: `./start.sh` (e `./start.sh update`).

## Collegamento sul desktop (Windows)
Al primo avvio `start.bat` crea da solo l'icona **SELF CASTLE** sul desktop e nel menu Start
(con l'icona del castello, terminale ridotto a icona); se c'è già non la tocca.
Per ricrearla in qualsiasi momento: doppio clic su `desktop\crea-collegamento.bat`, oppure `start.bat collegamento`.
Funziona anche con il desktop spostato su OneDrive e senza cambiare le impostazioni di PowerShell.
In alternativa, a mano: tasto destro su `start.bat` → *Invia a* → *Desktop (crea collegamento)*, poi
*Proprietà* → *Cambia icona* → `desktop\self-castle.ico`.

## Dove stanno i dati
- **Vault** (la tua conoscenza): `C:\Users\<te>\SECOND-SELF` — file Markdown leggibili con qualsiasi editor (anche Obsidian).
- **Stato locale** (indice, impostazioni): `%LOCALAPPDATA%\SecondSelf` — si può cancellare: viene ricostruito.
- Per cambiarli: copia `.env.example` in `.env` e imposta `SECOND_SELF_VAULT` / `SECOND_SELF_STATE`.

Al primo avvio viene creata solo la struttura delle cartelle con i documenti di sistema:
**nessun dato personale viene inventato o inserito automaticamente**. Dalla pagina *Primi passi*
puoi, se vuoi, creare alcune bozze iniziali (profilo, argomenti): sono marcate "Da verificare",
i progetti hanno stato "Da confermare", e vengono create solo quelle che selezioni.

Nota per chi aggiorna dalla Fase 1: i file di sistema già presenti nella vault (es.
`00_SYSTEM/SCHEMA.md`) non vengono sovrascritti; la versione aggiornata dello schema è in
[KNOWLEDGE_SCHEMA.md](KNOWLEDGE_SCHEMA.md). Il modello di progetto viene aggiornato solo se non
era stato modificato.

## Importare file
*La Camera d'Ingresso* (o trascina file e cartelle sul castello o su una torre): Markdown, testo,
PDF, Word, Excel (.xlsx), JSON, JSONL, CSV, HTML, SVG, immagini, audio, video, codice sorgente e
archivi ZIP (nessuno ZIP annidato, al massimo 2000 file e 1 GB). Fino a 50 MB per i documenti,
300 MB per audio e video. Nelle cartelle si saltano `.git`, `node_modules` e simili.
- **OCR delle immagini** (facoltativo): installa Tesseract (<https://github.com/UB-Mannheim/tesseract/wiki>,
  con la lingua italiana) e poi `backend\.venv\Scripts\pip install pytesseract pillow`. Senza, delle
  immagini si conservano l'originale e i dati tecnici.
- **Audio e video**: si conservano l'originale e i dati (per i WAV anche la durata); la trascrizione
  automatica non è disponibile.
Prima vedi l'anteprima e correggi titolo, tipo, cartella, tag e certezza; solo alla conferma i
documenti vengono scritti nella vault. L'originale (se scegli di conservarlo) va in `99_ASSETS/`
ed è collegato dal documento. I file già importati vengono riconosciuti dall'impronta.
Tutto avviene offline; i PDF scansionati (solo immagini) non hanno testo estraibile.
I file analizzati ma non ancora confermati restano in attesa anche dopo un riavvio: la Camera
d'Ingresso propone di riprenderli.

## Collegare un modello AI (facoltativo)
Tutto funziona anche senza. Per conversare con il Bibliotecario apri **Modelli e privacy AI** (`/ai`):

- **Solo su questo computer**: installa [Ollama](https://ollama.com), poi per esempio
  `ollama pull llama3.1` (conversazione) e `ollama pull nomic-embed-text` (ricerca semantica).
  Aggiungi il provider *Ollama* (indirizzo predefinito `http://localhost:11434`) e assegna i modelli.
- **Servizi esterni**: aggiungi Claude (Anthropic), OpenAI, Gemini o un'API compatibile OpenAI e
  incolla la chiave. Le chiavi restano nel portachiavi del sistema (se è installato il pacchetto
  facoltativo `keyring`) oppure in `secrets.json` nella cartella di stato, leggibile solo dal tuo
  utente. Non finiscono mai nella vault, nei log o nella sincronizzazione; si rimuovono dalla stessa pagina.
- La **modalità** decide cosa può uscire: *Locale* blocca ogni servizio esterno, *Assistita* mostra
  cosa verrebbe inviato e chiede conferma ogni volta, *Connessa* invia senza chiedere ma mai le
  sezioni escluse, i documenti con `private: true` o più passaggi del limite impostato.
- Cronologia delle conversazioni, indice dei passaggi e registro delle operazioni stanno in
  `ai.db` nella cartella di stato: sono per dispositivo e si possono ricostruire.

## Backup (fino alla Fase 4)
La vault è una normale cartella: per un backup completo basta copiarla (o comprimerla in .zip).
Backup automatici, ripristino e controlli di integrità arrivano nella Fase 4.

## Sviluppo
```bash
# backend
cd backend
python -m venv .venv && .venv/bin/pip install -r requirements-dev.txt   # Windows: .venv\Scripts\pip
.venv/bin/python -m app --no-browser                                    # API su 127.0.0.1:8765

# frontend con hot reload (in un altro terminale)
cd frontend && npm install && npm run dev                               # http://127.0.0.1:5173
```

## Test
```bash
cd backend && .venv/bin/python -m pytest -q     # 24 test: persistenza, storico, conflitti, indice, ricerca,
                                                # relazioni, progetti, inbox, importazione, prestazioni (600 documenti)
cd frontend && npm run build                    # type-check + build dell'interfaccia
```
