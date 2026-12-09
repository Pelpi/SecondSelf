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

Al primo avvio viene creata la struttura delle cartelle e un **profilo iniziale provvisorio**:
tutte le voci sono marcate "Da verificare" e i progetti hanno stato "Da confermare".
Confermale o correggile dall'interfaccia.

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
cd backend && .venv/bin/python -m pytest -q     # motore: persistenza, storico, conflitti, indice, ricerca
cd frontend && npm run build                    # type-check + build dell'interfaccia
```
