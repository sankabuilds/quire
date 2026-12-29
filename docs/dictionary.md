# English dictionary data

`Definition.tsx` shares lookup behavior between the selection popover and the footer search. Online lookup is off by default. With consent, the application CSP permits connections to `https://freedictionaryapi.com/api/v1/entries/en/`. The chapter CSP remains unchanged. Queries omit credentials and referrer, reject redirects, and follow a single Wiktionary “form of” reference within a five-second timeout. See the [README](../README.md) for attribution and limits.

`public/dictionary` contains plain-text entries extracted from Webster’s Unabridged Dictionary, a public-domain work in the US. Source: [Project Gutenberg eBook 29765](https://www.gutenberg.org/ebooks/29765), [UTF-8 text](https://www.gutenberg.org/cache/epub/29765/pg29765.txt), SHA-256 `86FB9C28C32008EA288CA4BCF34F4F0D3D11CCF9E0898294D98B73671497F1D3`. Check local copyright rules before redistributing outside the US.

To regenerate from a local copy, run `node scripts/dictionary.mjs path/to/pg29765.txt` from the project root. Normal builds use the checked-in JSON directly. The script splits capitalized headings, combines homographs and removes pronunciation and etymology before recognizable definition markers. Parsing is approximate; the source also contains historical usage and transcription errors.
