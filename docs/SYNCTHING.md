# Sincronizzare SECOND SELF tra due computer con Syncthing

Obiettivo: stessa base di conoscenza sul PC fisso e sul portatile, senza cloud.

## Cosa si sincronizza e cosa no

| Cartella | Sincronizzare? | Perché |
|---|---|---|
| **Vault** (`C:\Users\<te>\SECOND-SELF`) | **Sì** | È la conoscenza: file Markdown, storico, allegati. |
| **Stato locale** (`%LOCALAPPDATA%\SecondSelf`) | **No, mai** | Indice SQLite e impostazioni del singolo computer. Si ricostruisce da solo. |
| Cartella del programma (`second-self`) | No | È il codice; installalo su ciascun computer. |

## Configurazione (una volta)

1. Installa Syncthing su entrambi i computer: <https://syncthing.net/downloads/> (su Windows va bene *SyncTrayzor* o il pacchetto ufficiale). Apri l'interfaccia su <http://127.0.0.1:8384>.
2. **Inizializza la vault su un solo computer** (es. il fisso): avvia SECOND SELF una volta con `start.bat`. Crea la cartella `SECOND-SELF` con la struttura e i documenti di sistema (nessun dato personale). Chiudi l'app.
3. Sul fisso, in Syncthing: *Aggiungi cartella* → percorso `C:\Users\<te>\SECOND-SELF`, etichetta `SECOND-SELF`.
   - Scheda *Versionamento file*: consigliato **Versionamento semplice** (rete di sicurezza in più).
4. Collega i dispositivi: sul fisso *Azioni → Mostra ID*, sul portatile *Aggiungi dispositivo remoto* e incolla l'ID. Accetta su entrambi.
5. Condividi la cartella `SECOND-SELF` con il portatile e accettala lì, **scegliendo come percorso `C:\Users\<te>\SECOND-SELF`** (o un altro percorso, indicato poi in `.env` con `SECOND_SELF_VAULT`).
6. Attendi che il portatile mostri **"Aggiornato"**, poi avvia SECOND SELF anche sul portatile. Imposta un nome dispositivo diverso su ciascun computer (`SECOND_SELF_DEVICE=fisso` / `portatile` in `.env`) così lo storico dice da dove arriva ogni modifica.

La vault contiene già un file `.stignore` che esclude i file temporanei dell'app.

## Uso quotidiano

- Passi da un computer all'altro: **chiudi o lascia inattiva l'app sul primo, aspetta "Aggiornato" in Syncthing, apri l'app sul secondo.**
- L'app controlla le modifiche ai file ogni 3 secondi e aggiorna l'indice da sola. Lo stato è visibile in basso nella barra laterale.

## Limiti e avvertenze

- **Non modificare lo stesso documento contemporaneamente sui due computer.** Syncthing non unisce le modifiche: tiene entrambe le versioni creando un file `nome.sync-conflict-AAAAMMGG-HHMMSS-ID.md`.
- SECOND SELF rileva questi file, **non li sovrascrive e non li indicizza**, e li elenca in *Impostazioni → Indice e sincronizzazione*. Per risolvere: apri entrambi i file con un editor, riporta nell'originale ciò che manca, elimina il file di conflitto.
- Se un file cambia sul disco mentre lo stai modificando nell'app, il salvataggio viene rifiutato e la tua versione viene salvata in `00_SYSTEM/_conflicts/`. Nulla va perso.
- Non sincronizzare mai la cartella di stato locale né il file `index.db`.
- Syncthing non è un backup: una cancellazione si propaga. Il versionamento di Syncthing e i backup (Fase 4) servono a questo.
