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

---

# Il castello vivente (THE LIVING KNOWLEDGE CASTLE)

Evoluzione dello stesso progetto: il castello diventa esplorabile (piani, stanze, scaffali,
oggetti) ed espandibile (nuovi edifici). È **una rappresentazione** della base di conoscenza, non
una seconda base: nessun documento viene copiato, spostato su disco o duplicato.

## 7. Piano tecnico (come si integra senza rompere nulla)
| Fase | Cosa | Dove |
|---|---|---|
| Analisi | inventario di torri, indice, AI, rotte; scelta di non toccare schema SQLite e file | — |
| Esterno | edifici dinamici (torri a 4 architetture, case, padiglioni, biblioteche, laboratori), sentieri e ponticelli, tooltip, volo rapido con passaggio dalla porta e dissolvenza | `three/Castle3D.tsx` |
| Interni | stanze con muri in pietra, pavimenti per torre, travi, finestre ad arco, porte, scala a chiocciola, arredi per tipo di stanza, librerie | `three/Interior3D.tsx`, `pages/Inside.tsx` |
| Edifici | registro `castle.json`, posizionamento automatico, Laboratorio dell'Architetto | `backend/app/castle.py`, `pages/Workshop.tsx` |
| Biblioteche | scaffali calcolati, oggetti istanziati legati a documenti reali, paginazione, vista elenco | `castle.py` (`room`), `Interior3D.tsx` |
| Callimaco | luoghi nel castello, posizione delle fonti, mappa compatta, proposta "organizza questa struttura" | `ai/rag.py`, `ai/operations.py` |
| Ottimizzazione | interni caricati solo quando servono (lazy), InstancedMesh, frameloop sospeso fuori vista, qualità adattiva, fallback 2D | — |

Nessuna nuova dipendenza: three, @react-three/fiber e drei erano già presenti.

## 8. Modello dei dati
**`vault/00_SYSTEM/castle.json`** (versione di schema 1). Viaggia con la vault (Syncthing) e
sopravvive alla ricostruzione dell'indice. Ogni scrittura è atomica e conserva la versione
precedente in `00_SYSTEM/_history/castle/` (ultime 30). Se il file manca, il castello parte dalle
quattro torri originali.

```json
{
  "schema": 1,
  "structures": [{
    "id": "…", "slug": "casa-della-musica", "name": "Casa della Musica",
    "building_type": "house",            // tower | house | pavilion | library | lab | custom
    "architecture_style": "round",       // solo torri: round | square | octagonal | slender
    "size": "medium", "icon": "music",
    "primary_color": "#…", "secondary_color": "#…", "accent_color": "#…",
    "position": {"x": -16.25, "z": -6.25},
    "private": false, "ai_assign": true,
    "archive_status": "active",          // active | archived
    "is_system": false,                  // true per cultura, lavoro, creativita, personale
    "rules": {"categories": ["musica"], "tags": [], "types": [], "keywords": []},
    "rooms": [{"id": "sala-d-ascolto", "name": "Sala d'ascolto", "floor": 0, "kind": "gallery",
               "description": "", "rules": {…}, "fallback": true, "shelves": []}]
  }]
}
```

**Appartenenza di un documento a un edificio**: il campo `tower` già esistente accetta ora anche lo
slug di un edificio nuovo; in mancanza vale la regola dell'edificio (categoria o etichetta), poi le
regole delle quattro torri di sempre. Il motivo è visibile (`tower_origin`, con il nuovo valore `rule`).

**Stanze e scaffali** sono calcolati a ogni lettura: campo esplicito `room`/`shelf` > regole della
stanza (parole-radice, categorie, etichette, tipi) > stanza d'ingresso (`fallback`). Gli scaffali
raggruppano per categoria, etichetta o tipo (al massimo 8 per stanza; i gruppi piccoli vengono
riuniti). Ogni documento diventa un oggetto in base al tipo: libro, volume, pergamena, quadro,
registro, schermo, audio.

**Nessuna migrazione**: nessuna colonna nuova, nessuno schema modificato; `room` e `shelf` sono campi
facoltativi del frontmatter, ignorati dalle versioni precedenti. Per tornare indietro basta togliere
`castle.json` (o ripristinarne una versione da `_history`).

## 9. API
| Metodo | Percorso | Uso |
|---|---|---|
| GET | `/api/castle` | riepilogo: edifici, conteggi, tipi, icone |
| GET | `/api/castle/find?q=` | "dove si trova X": edifici, stanze, scaffali, documenti |
| GET | `/api/castle/locate/{doc_id}` | edificio → piano → stanza → scaffale di un documento |
| GET | `/api/castle/suggestions` | edifici suggeriti da categorie ed etichette frequenti senza casa |
| POST | `/api/castle/structures` | costruisce un edificio (posto libero calcolato) |
| GET/PUT | `/api/castle/structures/{slug}` | piani e stanze / modifica (nome, colori, stanze, regole) |
| POST | `…/{slug}/archive`, `…/{slug}/restore` | archivia/ripristina (non per le 4 torri) |
| DELETE | `…/{slug}` | elimina un edificio archiviato: i documenti restano |
| POST | `…/{slug}/move` | `{x, z}` validati oppure `{auto: true}` |
| GET | `…/{slug}/rooms/{room}?shelf=&offset=&per_shelf=` | stanza con scaffali paginati |
| POST | `/api/ai/ops/castle/organize` | proposta di stanze e regole da Callimaco (richiede approvazione) |

Spostare un documento (scheda nella stanza) usa la PATCH documento già esistente su `room` o `tower`,
con istantanea nella cronologia: **il file resta dov'è**.

## 10. Navigazione
- **Esterno**: orbita e zoom, tooltip, clic → volo verso la porta (≈1,2 s, ridotto o assente con
  "riduci movimento") e ingresso con dissolvenza; "Esci al castello" riporta alla vista d'insieme.
- **Interno**: due modalità sempre disponibili — *assistita* (pannello piani → stanze → scaffali,
  clic sul nome di uno scaffale per avvicinarsi) ed *Esplora* (WASD/frecce, trascina per guardarti
  intorno). Porte verso le stanze vicine, scala per gli altri piani.
- Briciole di pane `Il Castello → Edificio → Piano · Stanza → Scaffale`, ricerca e Callimaco
  sempre presenti, vista **Elenco** in ogni stanza (e unica vista senza WebGL).
- Link profondi: `/castle/:slug?room=&shelf=&doc=` (Callimaco e la ricerca portano direttamente
  allo scaffale e al documento evidenziato).

## 11. Il Laboratorio dell'Architetto (`/workshop`)
Crea, modifica, rinomina, ricolora, riordina stanze e piani, imposta regole, sposta sulla mappa,
archivia e ripristina. Le quattro torri originali sono protette (si possono rinominare, ricolorare e
riorganizzare, non archiviare né eliminare). "Lascia che Callimaco organizzi questa struttura"
produce una **proposta** (etichettata come suggerimento AI, con modello e provider) che diventa
effettiva solo se la usi e salvi. Il posizionamento automatico evita sovrapposizioni, fiume, strada
e altopiano, e preferisce i lati visibili dalla vista iniziale.

## 12. Privacy e AI
- Gli edifici marcati *privati* sono trattati come la Torre Personale: il loro contenuto non va a
  provider esterni finché la protezione è attiva.
- Callimaco riceve una mappa compatta del castello (nomi e conteggi, nessun contenuto) e risponde a
  "dov'è X" / "portami a Y" con luoghi verificati dall'indice; le fonti mostrano la loro posizione.
  Nessun cambiamento strutturale avviene senza la tua approvazione.
- Ollama: `think` disattivato al livello superiore della richiesta, `num_ctx` 4096, `num_predict`
  1024, temperatura 0.3, `keep_alive` "5m", solo testo della risposta; tutto configurabile in
  *Impostazioni AI*. Nessun fallback cloud, nessun modello più pesante attivato automaticamente.

## 13. Prestazioni (obiettivo: RTX 3060)
Interni e Laboratorio in chunk separati caricati al bisogno; oggetti e pietre in InstancedMesh (un
draw call per tipo di oggetto); al massimo 40 oggetti per scaffale con paginazione; render sospeso
quando la scena non è visibile; `PerformanceMonitor` abbassa qualità e ombre se il frame rate cala;
senza WebGL resta il castello in SVG e la vista elenco.

## 14. Limiti del castello vivente
- Gli interni sono una stanza tipo per piano (stessa pianta, arredi e materiali diversi): non c'è
  ancora un editor libero di pianta e mobili.
- Al massimo 8 scaffali visibili per stanza; oltre, i gruppi piccoli vengono riuniti.
- La proposta di Callimaco richiede un modello configurato; senza AI il Laboratorio funziona a mano.
