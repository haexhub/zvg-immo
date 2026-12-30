// Privacy notice shown on /datenschutz. It describes what the app actually
// does: change it together with any new storage, cookie or outside service.

export interface PrivacySection {
  title: string
  paragraphs: string[]
}

export const PRIVACY_TEXT: Record<'de' | 'en', PrivacySection[]> = {
  de: [
    {
      title: 'Aufruf der Seite',
      paragraphs: [
        'Beim Aufruf verarbeitet unser Server die IP-Adresse, die aufgerufene Adresse, den Zeitpunkt und Angaben zum Browser, um die Seite auszuliefern, Fehler zu beheben und Missbrauch abzuwehren. Rechtsgrundlage ist unser berechtigtes Interesse an einem sicheren Betrieb (Art. 6 Abs. 1 lit. f DSGVO). Der Server steht bei einem Hosting-Anbieter, der die Daten in unserem Auftrag verarbeitet.',
      ],
    },
    {
      title: 'Besucherstatistik',
      paragraphs: [
        'Wir zählen Seitenaufrufe mit Umami, das wir selbst auf unserem Server betreiben. Erfasst werden aufgerufene Seite, verweisende Seite, Kampagnenparameter (utm_*), Browser, Betriebssystem, Gerätetyp, Bildschirmgröße, Sprache und der aus der IP-Adresse abgeleitete ungefähre Standort. Suchfilter werden nicht übertragen. Umami setzt keine Cookies und speichert die IP-Adresse nicht; wiederkehrende Aufrufe erkennt es an einem zeitlich begrenzten Prüfwert. Die Daten gehen nicht an Dritte. Rechtsgrundlage ist unser Interesse, die Nutzung der Seite zu verstehen (Art. 6 Abs. 1 lit. f DSGVO). Du kannst dem widersprechen, zum Beispiel per E-Mail an uns.',
      ],
    },
    {
      title: 'Cookies und Speicher im Browser',
      paragraphs: [
        'Wir speichern nur, was für die von dir genutzten Funktionen nötig ist (§ 25 Abs. 2 TDDDG): Sprache, Währung und Farbschema als Cookie, die zuletzt genutzten Suchen und bei angemeldeten Nutzern die Anmeldung im lokalen Speicher des Browsers. Du kannst diese Daten jederzeit im Browser löschen.',
      ],
    },
    {
      title: 'Nutzerkonto, Suchen und Benachrichtigungen',
      paragraphs: [
        'Für ein Konto speichern wir E-Mail-Adresse und Passwort (nur als Prüfwert), dazu deine gespeicherten Suchen, deine Merkliste, Benachrichtigungen und selbst erzeugte API-Schlüssel. E-Mails zu Registrierung, Passwort und Benachrichtigungen verschicken wir über einen E-Mail-Dienstleister. Rechtsgrundlage ist die Bereitstellung des Kontos (Art. 6 Abs. 1 lit. b DSGVO). Die Daten bleiben gespeichert, bis du die Löschung des Kontos verlangst.',
      ],
    },
    {
      title: 'Anfragen an Anwälte',
      paragraphs: [
        'Sendest du eine Anfrage, speichern wir sie und leiten deine Nachricht zusammen mit deiner E-Mail-Adresse an den ausgewählten Anwalt weiter, damit dieser dir antworten kann (Art. 6 Abs. 1 lit. b DSGVO). Für die weitere Verarbeitung dort ist der Anwalt selbst verantwortlich.',
      ],
    },
    {
      title: 'Karten, Bilder, Standort und externe Links',
      paragraphs: [
        'Karten lädt dein Browser direkt von OpenStreetMap, Esri oder MapTiler; dabei erhält der jeweilige Anbieter deine IP-Adresse, auch außerhalb der EU. Einzelne Bilder können direkt von den Quellportalen geladen werden. Deinen Standort verwenden wir nur, wenn du die Umkreissuche auslöst und dein Browser das erlaubt. Links zu Quellportalen oder Kalenderdiensten übermitteln erst beim Anklicken Daten.',
      ],
    },
    {
      title: 'Angaben aus öffentlichen Bekanntmachungen',
      paragraphs: [
        'Die Angaben zu Versteigerungen stammen aus öffentlich zugänglichen Bekanntmachungen und Gutachten der Quellportale. Soweit darin personenbezogene Daten enthalten sind, verarbeiten wir sie, um die Angebote auffindbar zu machen (Art. 6 Abs. 1 lit. f DSGVO). Zur Auswertung von Texten und Dokumenten setzen wir auch KI-Dienste ein, deren Anbieter außerhalb der EU sitzen können. Betroffene können widersprechen oder die Entfernung verlangen.',
      ],
    },
    {
      title: 'Deine Rechte',
      paragraphs: [
        'Du kannst Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung und Datenübertragbarkeit verlangen und Verarbeitungen auf Grundlage berechtigter Interessen widersprechen (Art. 15 bis 21 DSGVO). Außerdem kannst du dich bei einer Datenschutz-Aufsichtsbehörde beschweren (Art. 77 DSGVO).',
      ],
    },
  ],
  en: [
    {
      title: 'Visiting the site',
      paragraphs: [
        'When you visit, our server processes your IP address, the requested address, the time and browser details to deliver the page, fix errors and prevent abuse. The legal basis is our legitimate interest in secure operation (Art. 6(1)(f) GDPR). The server is run by a hosting provider that processes the data on our behalf.',
      ],
    },
    {
      title: 'Visitor statistics',
      paragraphs: [
        'We count page views with Umami, which we run on our own server. It records the page, the referring site, campaign parameters (utm_*), browser, operating system, device type, screen size, language and the approximate location derived from the IP address. Search filters are not transmitted. Umami sets no cookies and does not store the IP address; it recognises repeat views by a time-limited hash. The data is not passed to third parties. The legal basis is our interest in understanding how the site is used (Art. 6(1)(f) GDPR). You may object, for example by e-mail.',
      ],
    },
    {
      title: 'Cookies and browser storage',
      paragraphs: [
        'We only store what the features you use require (section 25(2) TDDDG): language, currency and colour theme as cookies, recent searches and, if you are signed in, your session in the browser’s local storage. You can delete this data in your browser at any time.',
      ],
    },
    {
      title: 'Account, searches and alerts',
      paragraphs: [
        'For an account we store your e-mail address and password (as a hash only), your saved searches, watchlist, alerts and API keys you create. Sign-up, password and alert e-mails are sent through an e-mail provider. The legal basis is providing the account (Art. 6(1)(b) GDPR). The data is kept until you ask us to delete the account.',
      ],
    },
    {
      title: 'Inquiries to lawyers',
      paragraphs: [
        'If you send an inquiry, we store it and forward your message together with your e-mail address to the lawyer you chose, so that they can reply (Art. 6(1)(b) GDPR). The lawyer is responsible for any further processing.',
      ],
    },
    {
      title: 'Maps, images, location and external links',
      paragraphs: [
        'Your browser loads maps directly from OpenStreetMap, Esri or MapTiler; the provider receives your IP address, possibly outside the EU. Some images may be loaded directly from the source portals. We use your location only when you start a nearby search and your browser allows it. Links to source portals or calendar services transmit data only once you click them.',
      ],
    },
    {
      title: 'Data from public notices',
      paragraphs: [
        'Auction details come from publicly available notices and appraisals on the source portals. Where they contain personal data, we process it to make the offers findable (Art. 6(1)(f) GDPR). We also use AI services, whose providers may be outside the EU, to analyse texts and documents. Affected persons may object or request removal.',
      ],
    },
    {
      title: 'Your rights',
      paragraphs: [
        'You may request access, rectification, erasure, restriction and data portability, and object to processing based on legitimate interests (Art. 15 to 21 GDPR). You may also lodge a complaint with a data protection authority (Art. 77 GDPR).',
      ],
    },
  ],
}
