# Installazione e avvio

## Requisiti
- **Python 3.11 o superiore** — <https://www.python.org/downloads/> (su Windows spunta *Add python.exe to PATH*).
- **Node.js LTS** — <https://nodejs.org/> — serve solo la prima volta, per compilare l'interfaccia.

## Avvio (Windows)
1. Scarica o clona la cartella `second-self` dove preferisci (es. `C:\Programmi-Personali\second-self`).
2. Doppio clic su **`start.bat`**.
   - Il primo avvio richiede qualche minuto: crea l'ambiente Python e compila l'interfaccia.
   - Poi si apre il browser su <http://127.0.0.1:8765>.
3. Per fermare l'app chiudi la finestra nera del terminale.

Dopo aver aggiornato il codice: `start.bat update` (reinstalla e ricompila).

Linux/macOS: `./start.sh` (e `./start.sh update`).

## Collegamento sul desktop (Windows)
1. Tasto destro su `start.bat` → *Mostra altre opzioni* → *Crea collegamento*.
2. Sposta il collegamento sul desktop e rinominalo "SECOND SELF".
3. (Facoltativo) Tasto destro → *Proprietà* → *Esegui: Ridotto a icona*, così il terminale non resta in primo piano.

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
Pagina *Importa* (o trascina i file): `.md .txt .pdf .docx .json .csv`, fino a 50 MB ciascuno.
Prima vedi l'anteprima e correggi titolo, tipo, cartella, tag e certezza; solo alla conferma i
documenti vengono scritti nella vault. L'originale (se scegli di conservarlo) va in `99_ASSETS/`
ed è collegato dal documento. I file già importati vengono riconosciuti dall'impronta.
Tutto avviene offline; i PDF scansionati (solo immagini) non hanno testo estraibile: niente OCR.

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
