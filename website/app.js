const REPO_API = 'https://api.github.com/repos/FMDdars/CHURCHFLOW/releases/latest';
const FALLBACK_INSTALLER = 'https://github.com/FMDdars/CHURCHFLOW/releases/download/v0.9.112/ChurchFlow-Setup-0.9.112-x64.exe';
const FALLBACK_PORTABLE = 'https://github.com/FMDdars/CHURCHFLOW/releases/download/v0.9.112/ChurchFlow-Portable-0.9.112-x64.exe';

document.getElementById('year').textContent = new Date().getFullYear();

const menuToggle = document.getElementById('menuToggle');
const mainNav = document.getElementById('mainNav');
menuToggle.addEventListener('click', () => {
  const open = mainNav.classList.toggle('open');
  menuToggle.setAttribute('aria-expanded', String(open));
});
mainNav.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
  mainNav.classList.remove('open');
  menuToggle.setAttribute('aria-expanded', 'false');
}));

async function loadLatestRelease() {
  const version = document.getElementById('releaseVersion');
  const date = document.getElementById('releaseDate');
  const installer = document.getElementById('installerLink');
  const portable = document.getElementById('portableLink');
  const status = document.getElementById('downloadStatus');

  // Keep both controls pointed at a real installer even if the GitHub API is
  // temporarily unavailable or blocked by a browser/network extension.
  installer.href = FALLBACK_INSTALLER;
  portable.href = FALLBACK_PORTABLE;

  try {
    const response = await fetch(REPO_API, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store'
    });
    if (!response.ok) throw new Error('Latest release lookup failed.');

    const release = await response.json();
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const setupAsset = assets.find(asset =>
      /^ChurchFlow-Setup-.*-x64\.exe$/i.test(asset.name)
    );
    const portableAsset = assets.find(asset =>
      /^ChurchFlow-Portable-.*-x64\.exe$/i.test(asset.name)
    );

    if (setupAsset?.browser_download_url) installer.href = setupAsset.browser_download_url;
    if (portableAsset?.browser_download_url) portable.href = portableAsset.browser_download_url;

    version.textContent = release.tag_name
      ? `Latest release ${release.tag_name}`
      : 'Latest published release';

    if (release.published_at) {
      date.textContent = new Date(release.published_at).toLocaleDateString(undefined, {
        year: 'numeric', month: 'short', day: 'numeric'
      });
    }

    status.textContent = setupAsset
      ? 'Your download starts directly from the official ChurchFlow installer.'
      : 'The latest release has no matching setup file yet. The download link remains on the last confirmed installer.';
  } catch (error) {
    version.textContent = 'Latest available installer';
    date.textContent = '';
    status.textContent = 'Direct installer download is ready. Release details could not be refreshed, so the last confirmed installer is linked.';
  }
}

loadLatestRelease();