# Anki

Gari sends cards to desktop Anki on this computer. Open Anki and select the profile that should receive your cards. No Gari account is required.

## Connect

1. In desktop Anki, open **Tools → Add-ons**. If AnkiConnect is already enabled, leave Anki open and skip installation. Otherwise choose **Get Add-ons**, enter **2055492159** and restart Anki.
2. In the full Chrome extension, open **Settings → Integrations → Anki**. If your AnkiConnect installation requires an API key, enter it under **Deck & connection**.
3. Select **Test connection**. Approve local access in Chrome and allow only Gari if Anki asks. Testing sends no cards.
4. Under **Deck & connection**, choose the deck where you want to study. **Basic** gives you a question on the front and an answer on the back. Keep Anki open when you send cards.

## Make a card

1. Select text on a webpage. Right-click and choose **Gari → Add to Anki** to open a draft. For an existing highlight, click the stacked cards with an **A** under the passage in the side panel. From Home, choose **Select**, check a highlight, then choose **Anki**.
2. Check the deck and note type. **Load decks** refreshes your choices. For a Basic card, put a question on the front and the answer on the back. Review **Include source** before sending.
3. Choose **Add to Anki** or press **⌘ + Enter** on Mac or **Ctrl + Enter** on Windows. Open the chosen deck in Anki to study. Connecting alone never sends your library.

Items marked **Always private** are excluded. For a dictionary card, look up a word and choose **Prepare Anki card**.

If Anki is unavailable, reopen the same item to recover the saved draft, check the connection and retry. Gari checks for a matching card before adding it again. **Cancel** discards the draft. **Last connected** shows the last successful check. Test again if you switch profiles.

## Privacy

Gari uses only `http://127.0.0.1:8765` for AnkiConnect. Chrome may describe the permission more broadly because its host permissions cover all ports. A connection check reads deck and note-type names. When you send a card, Anki receives the previewed fields and a tag used to prevent duplicates. If you include the source, its path may contain private information even after Gari removes credentials, query parameters and fragments. Review it before sending. Anki’s own sync settings control whether cards later reach AnkiWeb.

Gari keeps the optional API key and drafts in its local encrypted vault, outside exported library backups. **Forget Anki settings** clears connection preferences and the saved key. Your Anki cards remain in place. Remove browser access separately in Chrome’s extension settings.

## Verification

Tested with an isolated desktop Anki 25.09.2 profile and the AnkiConnect v6 API. A temporary Chrome for Testing profile sent one synthetic highlight and one dictionary word. Reading the resulting notes from Anki confirmed the fields, sources and two distinct cards. An offline send preserved the draft through a panel reload. Retrying after a lost response created no duplicate.

The automated run used a private copy of the extension with local host access pre-granted and opened the side panel page directly against the test tab. Check Chrome’s native permission prompt and panel controls manually on first use. No personal Anki collection was used.
