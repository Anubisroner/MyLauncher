//! Fenêtre Google Images de l'application : l'image choisie revient dans la fiche du jeu.
//! La page Google n'a aucun accès à l'application. picker.js demande l'ouverture d'une adresse réservée,
//! jamais chargée, que l'on intercepte ici pour y lire le lien de l'image.
use crate::covers::encode;
use std::thread;
use tauri::{webview::NewWindowResponse, AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "picker";
/// Adresse réservée (« .invalid » n'existe jamais sur Internet), la même que dans picker.js.
const PICKED_HOST: &str = "mylauncher.invalid";

/// Images verticales (iar:t) correspondant au nom du jeu.
fn search_url(name: &str) -> Result<Url, String> {
    format!("https://www.google.com/search?udm=2&hl=fr&tbs=iar:t&q={}", encode(&format!("{name} cover png")))
        .parse()
        .map_err(|_| "Nom de jeu invalide.".to_string())
}

/// Lien de l'image choisie, si l'adresse est celle réservée à cet usage.
fn picked_image(url: &Url) -> Option<String> {
    if url.host_str() != Some(PICKED_HOST) { return None; }
    url.query_pairs()
        .find(|(name, _)| name == "url")
        .map(|(_, image)| image.into_owned())
        .filter(|image| image.starts_with("https://"))
}

/// La fenêtre ne quitte jamais Google : google.com, www.google.fr, consent.google.co.uk…
fn is_google(url: &Url) -> bool {
    let Some(host) = url.host_str() else { return url.as_str() == "about:blank" };
    let mut labels: Vec<&str> = host.split('.').collect();
    let suffix = labels.iter().rposition(|label| *label == "google").map(|i| labels.split_off(i + 1));
    url.scheme() == "https" && match suffix.as_deref() {
        Some([tld]) => *tld == "com" || tld.len() == 2,
        Some([second, country]) => ["co", "com"].contains(second) && country.len() == 2,
        _ => false,
    }
}

/// Asynchrone : sous Windows, créer une fenêtre dans une commande synchrone bloque l'application.
#[tauri::command(async)]
pub fn open_picker(app: AppHandle, name: String) -> Result<(), String> {
    let url = search_url(&name)?;
    if let Some(window) = app.get_webview_window(LABEL) {
        window.navigate(url).map_err(|e| e.to_string())?;
        return window.set_focus().map_err(|e| e.to_string());
    }
    let handle = app.clone();
    let mut builder = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::External(url))
        .title("Choisir une jaquette")
        .inner_size(1100.0, 760.0)
        .center()
        .initialization_script(include_str!("picker.js"))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_navigation(move |url| {
            if url.host_str() != Some(PICKED_HOST) { return is_google(url); }
            if let Some(image) = picked_image(url) {
                // Hors du gestionnaire : y fermer la fenêtre directement pourrait la bloquer
                let app = handle.clone();
                thread::spawn(move || {
                    let _ = app.emit_to("main", "cover-picked", image);
                    if let Some(window) = app.get_webview_window(LABEL) { let _ = window.close(); }
                });
            }
            false
        });
    if let Some(main) = app.get_webview_window("main") {
        builder = builder.parent(&main).map_err(|e| e.to_string())?;
    }
    builder.build().map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(text: &str) -> Url { text.parse().unwrap() }

    #[test]
    fn la_fenetre_reste_sur_google() {
        for ok in ["https://www.google.com/search?q=x", "https://consent.google.fr/m", "https://google.co.uk/", "about:blank"] {
            assert!(is_google(&url(ok)), "{ok}");
        }
        for ko in ["https://example.com/", "https://google.com.evil.org/", "https://google.evil.com/", "https://notgoogle.com/", "http://www.google.com/", "file:///c:/x"] {
            assert!(!is_google(&url(ko)), "{ko}");
        }
    }

    #[test]
    fn lit_l_image_choisie() {
        assert_eq!(picked_image(&url("https://mylauncher.invalid/?url=https%3A%2F%2Fa.b%2Fc.png%3Fx%3D1%26y%3D2")).as_deref(), Some("https://a.b/c.png?x=1&y=2"));
        for ko in ["https://mylauncher.invalid/?url=file%3A%2F%2F%2Fc%3A%2Fx", "https://mylauncher.invalid/", "https://www.google.com/?url=https%3A%2F%2Fa.b"] {
            assert_eq!(picked_image(&url(ko)), None);
        }
    }

    #[test]
    fn encode_le_nom_du_jeu() {
        assert!(search_url("A&B #1").unwrap().as_str().ends_with("q=A%26B%20%231%20cover%20png"));
    }
}
