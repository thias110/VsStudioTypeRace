// First-visit banner: what the five pages do, how the tutorials work and why some shortcuts
// are practised "en reconnaissance". Never blocking (not a dialog), closed for good with one
// button, the choice kept in the preferences.
import { repository } from '../storage/repository.ts';
import { h } from './dom.ts';

export function shouldShowOnboarding(): boolean {
  return repository().getPreferences().onboarding?.dismissed !== true;
}

/** The banner, or null when the user already closed it. `afterClose`: where the focus goes. */
export function onboardingBanner(afterClose: () => void): HTMLElement | null {
  if (!shouldShowOnboarding()) return null;
  const banner = h(
    'aside',
    { class: 'onboarding', 'aria-labelledby': 'onboarding-title' },
    h('h2', { id: 'onboarding-title' }, 'Bienvenue sur VsStudioTypeRace'),
    h('p', {}, 'Un entraîneur de frappe pour développeurs, tout en local : tes résultats restent dans ce navigateur.'),
    h(
      'ul',
      { class: 'onboarding-pages' },
      h('li', {}, h('strong', {}, 'Code'), ' : taper des extraits (PHP, SQL, C#…) tels quels, avec la carte « Aujourd\'hui » (objectif, série, défi du jour).'),
      h('li', {}, h('strong', {}, 'Commandes'), ' : Git, bash et PowerShell, chaque commande liée à sa documentation, avec une révision du jour.'),
      h('li', {}, h('strong', {}, 'Tutoriels'), ' : 10 leçons courtes par éditeur. Chaque leçon explique quelques raccourcis qui vont ensemble, puis les fait pratiquer ; elle est réussie à 80 % de bonnes réponses.'),
      h('li', {}, h('strong', {}, 'Raccourcis'), ' : VS Code et Visual Studio, à exécuter au clavier, avec une révision du jour en 5 boîtes.'),
      h('li', {}, h('strong', {}, 'Statistiques'), ' : vitesse, précision, maîtrise, export de l\'historique.'),
      h('li', {}, h('strong', {}, 'Multijoueur'), ' : courses en réseau local avec tes amis, si l\'un de vous lance le petit serveur du projet (npm run multi).'),
    ),
    h(
      'p',
      { class: 'note' },
      h('strong', {}, 'Raccourcis « en reconnaissance » : '),
      'certains raccourcis ne peuvent pas être tapés dans une page web, parce que le navigateur les garde pour lui (Ctrl+W, Ctrl+T, Ctrl+Tab…) ou parce que leur touche sur un clavier suisse romand n\'est pas encore confirmée (Ctrl+/, Ctrl+]…). Pour ceux-là, tu choisis la bonne combinaison parmi 4 au lieu de la taper.',
    ),
  );
  const close = h('button', { type: 'button', class: 'btn btn-ink' }, 'Compris, ne plus afficher');
  close.addEventListener('click', () => {
    repository().setPreferences({ onboarding: { dismissed: true } });
    banner.remove();
    afterClose();
  });
  banner.append(h('div', { class: 'toolbar' }, close, h('a', { class: 'btn btn-outline-ink', href: '#/tutorials' }, 'Commencer par un tutoriel')));
  return banner;
}
