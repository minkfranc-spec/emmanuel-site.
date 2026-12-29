# EMMANUEL

Site statique du ministère EMMANUEL et applications Android Flutter dans
[`flutter_app/`](./flutter_app/).

Pour générer l'APK personnel de gestion, installez Flutter et le SDK Android,
puis exécutez :

```sh
cd flutter_app
flutter build apk --flavor gestion -t lib/gestion.dart --release
```

L'APK est créé dans
`flutter_app/build/app/outputs/flutter-apk/app-gestion-release.apk`.

Cette application travaille sur une copie locale isolée de `gestion-franc.html`.
Elle permet de consulter le site public et de lire `data2.json` sans publier de
modification.

Après une modification de la page web, recopiez `gestion-franc.html` dans
`flutter_app/assets/gestion-franc.html` avant de reconstruire l'APK.

Pour générer le lecteur personnel avec lecture audio en arrière-plan :

```sh
cd flutter_app
flutter build apk --flavor lecteur -t lib/lecteur.dart --release
```

L'APK est créé dans
`flutter_app/build/app/outputs/flutter-apk/app-lecteur-release.apk`.
Le lecteur embarque `lecteur-messages.html`, mais récupère toujours
`data2.json` directement depuis GitHub. Après une modification de cette page, recopiez-la
dans `flutter_app/assets/lecteur-messages.html` avant de reconstruire l'APK.

## Manquements connus / À revoir

### Chevauchement bandeau Nouvel An / bouton Favoris (constaté le 29/12/2026, test mobile 360 px)

- Sur mobile 360 px, le bouton flottant Favoris recouvre le coin supérieur droit du
  bandeau Nouvel An sur environ 6 px et effleure le bord haut du bouton fermer ×
  (environ 1 px).
- Le centre du bouton × reste libre et cliquable et le bandeau reste utilisable.
  Le chevauchement est visible seulement les 31/12 et 01/01, seuls jours d'affichage
  du bandeau.
- Décision du 29/12/2026 : on laisse pour cette année, à corriger l'an prochain,
  éventuellement en session Antigravity pour une correction rapide.
- Piste de correction à vérifier le moment venu : décaler le bouton Favoris ou le
  bandeau sur mobile pendant la période des vœux, sans casser le bouton fermer ni
  créer de débordement horizontal. Retester en simulation 31/12 et 01/01 à 360 px
  après correction.