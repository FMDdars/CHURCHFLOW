// Small renderer-side controller for the account panel. Secrets and tokens remain in Electron main.
(() => {
  const $ = (id) => document.getElementById(id);
  const desktop = window.churchflowDesktop;
  if (!desktop?.getProAccountStatus) return;
  const status = $('proAccountStatus');
  const notice = $('proAccountNotice');
  const signInForm = $('proSignInForm');
  const signOut = $('proSignOut');
  const activate = $('proActivateDevice');
  const brandLoginButton = $('brandLoginButton');
  const brandLoginLogo = $('brandLoginLogo');
  const accountSection = $('proAccountSettingsSection');
  const settingsDialog = $('settingsDialog');
  const email = $('proEmail');
  const password = $('proPassword');
  const show = (message, isError = false) => { notice.textContent = message; notice.dataset.state = isError ? 'error' : 'info'; };
  const render = (state) => {
    if (brandLoginButton) brandLoginButton.textContent = state?.signedIn ? 'Account' : 'Sign in';
    if (!state?.configured) {
      status.textContent = 'Not configured';
      show('ChurchFlow Pro sign-in will be available after the project administrator configures the public Supabase project settings.');
      signInForm.hidden = true; signOut.hidden = true; activate.hidden = true; return;
    }
    if (!state.signedIn) {
      status.textContent = 'Not signed in';
      signInForm.hidden = false; signOut.hidden = true; activate.hidden = true;
      show(state.message || 'Sign in with the account used to purchase ChurchFlow Pro.'); return;
    }
    const hasEntitlement = state.entitlement?.active === true;
    const deviceActive = state.deviceActive === true;
    status.textContent = hasEntitlement
      ? (deviceActive ? 'Pro active on this computer' : 'Activation required')
      : 'Signed in · Free licence';
    signInForm.hidden = true; signOut.hidden = false; activate.hidden = !hasEntitlement || deviceActive;
    show(state.message
      ? state.email + ' · Licence verification unavailable: ' + state.message
      : state.email + (hasEntitlement
        ? (deviceActive
          ? ' · ' + state.entitlement.planId + ' licence verified on this computer.'
          : ' · Pro licence found. Activate this computer before using Pro features.')
        : ' · No active Pro licence on this account.'));
  };
  const openAccountPanel = () => {
    if (settingsDialog && !settingsDialog.open) settingsDialog.showModal();
    if (accountSection) accountSection.open = true;
    window.setTimeout(() => $('proAccountAccessPanel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 0);
    if (signInForm && !signInForm.hidden && email && !email.value) email.focus({ preventScroll: true });
  };
  brandLoginButton?.addEventListener('click', openAccountPanel);
  brandLoginLogo?.addEventListener('click', openAccountPanel);
  const refresh = async () => { try { const account = await desktop.getProAccountStatus(); render(account); window.dispatchEvent(new CustomEvent('churchflow:pro-status-updated', { detail: account })); } catch (error) { show(error.message || 'Could not load account status.', true); window.dispatchEvent(new CustomEvent('churchflow:pro-status-updated', { detail: null })); } };
  const sendPresence = async () => { try { await desktop.presenceHeartbeat(document.visibilityState === 'visible' && document.hasFocus() ? 'in-use' : 'idle'); } catch { /* Presence must never interrupt presenting. */ } };
  sendPresence();
  const presenceTimer = window.setInterval(sendPresence, 30000);
  document.addEventListener('visibilitychange', sendPresence);
  window.addEventListener('focus', sendPresence);
  window.addEventListener('blur', sendPresence);
  window.addEventListener('beforeunload', () => { window.clearInterval(presenceTimer); desktop.presenceHeartbeat('offline').catch(() => {}); });
  signInForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = signInForm.querySelector('button[type="submit"]'); button.disabled = true;
    show('Signing in securely…');
    try {
      const result = await desktop.proSignIn({ email: email.value.trim(), password: password.value });
      password.value = '';
      if (!result?.signedIn) throw new Error(result?.error || 'Sign-in failed.');
      show('Signed in. Checking your ChurchFlow Pro licence…');
      await desktop.proValidateDevice();
      await refresh();
    } catch (error) { show(error.message || 'Sign-in failed.', true); }
    finally { button.disabled = false; }
  });
  signOut.addEventListener('click', async () => {
    // Revoke premium UI synchronously on the operator's logout action, before any network work.
    window.dispatchEvent(new CustomEvent('churchflow:account-signing-out'));
    try {
      try { await desktop.presenceHeartbeat('offline'); } catch {}
      await desktop.proSignOut();
    } catch (error) {
      show(error.message || 'Could not complete sign-out. Please try again.', true);
    } finally {
      await refresh();
    }
  });
  activate.addEventListener('click', async () => {
    activate.disabled = true; show('Activating this computer…');
    try { const result = await desktop.proActivateDevice(); show(result.message || 'This computer is activated for ChurchFlow Pro.'); await refresh(); }
    catch (error) { show(error.message || 'Could not activate this computer.', true); }
    finally { activate.disabled = false; }
  });
  refresh();
})();
