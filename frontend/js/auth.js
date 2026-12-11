(() => {
  'use strict';
  const { api, esc, toast } = window.QA;

  function validatePasswordStrength(pw) {
    const issues = [];
    if (pw.length < 10) issues.push('At least 10 characters');
    if (!/[A-Z]/.test(pw)) issues.push('One uppercase letter');
    if (!/[a-z]/.test(pw)) issues.push('One lowercase letter');
    if (!/[0-9]/.test(pw)) issues.push('One digit');
    return issues;
  }

  function showFormError(el, msg) {
    if (!el) return;
    if (!msg) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.classList.remove('hidden');
    el.textContent = msg;
  }

  function initLogin() {
    const form = document.getElementById('login-form');
    if (!form) return;
    const errBox = document.getElementById('login-error');
    const submitBtn = document.getElementById('login-submit');
    const params = new URLSearchParams(location.search);
    const nextUrl = params.get('next');
    const safeNext = nextUrl && nextUrl.startsWith('/') && !nextUrl.startsWith('//') ? nextUrl : '/library';

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      showFormError(errBox, '');
      const email = form.email.value.trim();
      const password = form.password.value;
      if (!email || !password) {
        return showFormError(errBox, 'Please enter both your email address and password.');
      }
      submitBtn.disabled = true;
      submitBtn.textContent = 'Signing in...';
      try {
        const res = await api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        if (!res.ok) {
          showFormError(errBox, res.error || 'Could not sign in.');
          submitBtn.disabled = false;
          submitBtn.textContent = 'Sign In to Arena';
          return;
        }
        toast('Welcome back to Andzee!', 'success');
        location.href = safeNext;
      } catch {
        showFormError(errBox, 'Network error while connecting to server.');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Sign In to Arena';
      }
    });

    const guestBtn = document.getElementById('login-guest-btn');
    if (guestBtn) {
      guestBtn.addEventListener('click', async () => {
        guestBtn.disabled = true;
        guestBtn.textContent = 'Creating Guest Profile...';
        const user = await window.QA.ensureGuestSession();
        if (user) {
          toast('Guest profile active! Play now — link an account anytime.', 'success');
          location.href = safeNext === '/library' ? '/join' : safeNext;
        } else {
          guestBtn.disabled = false;
          guestBtn.textContent = 'Continue Without Account (Guest Mode)';
          showFormError(errBox, 'Could not initialize guest session.');
        }
      });
    }

    const toggleRec = document.getElementById('toggle-recover-btn');
    const recForm = document.getElementById('guest-recover-form');
    const recErr = document.getElementById('guest-recover-err');
    const recResult = document.getElementById('guest-recover-result');
    if (toggleRec && recForm) {
      toggleRec.addEventListener('click', () => recForm.classList.toggle('hidden'));
      recForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormError(recErr, '');
        const codeInput = document.getElementById('guest-recover-code')?.value.trim();
        const btn = document.getElementById('guest-recover-submit');
        btn.disabled = true;
        btn.textContent = 'Restoring...';
        const r = await api('/api/auth/guest/recover', {
          method: 'POST',
          body: JSON.stringify({ recoveryCode: codeInput }),
        });
        if (!r.ok) {
          showFormError(recErr, r.error || 'Could not restore guest profile.');
          btn.disabled = false;
          btn.textContent = 'Restore Guest Identity';
          return;
        }
        recForm.classList.add('hidden');
        if (recResult) {
          recResult.classList.remove('hidden');
          recResult.innerHTML = `
            <div class="font-bold text-electric-lime">Guest Profile Restored (${esc(r.user?.nickname || r.user?.name)})</div>
            <p class="text-label-sm text-dark-on-surface-variant">Your previous recovery code was invalidated and rotated. Save your new code now:</p>
            <div class="rounded bg-dark-surface px-3 py-2 font-mono text-label-md text-electric-lime select-all">${esc(r.recoveryCode || '')}</div>
            <a href="${esc(safeNext === '/library' ? '/profile' : safeNext)}" class="inline-block w-full text-center rounded-lg bg-electric-lime py-2 text-label-md font-bold text-dark-on-primary">Continue to Arena</a>
          `;
        } else {
          location.href = safeNext === '/library' ? '/profile' : safeNext;
        }
      });
    }
  }

  function initRegister() {
    const form = document.getElementById('register-form');
    if (!form) return;
    const errBox = document.getElementById('reg-error');
    const pwInput = form.password;
    const meter = document.getElementById('reg-pw-meter');
    const submitBtn = document.getElementById('reg-submit');

    const renderMeter = () => {
      const pw = pwInput.value;
      if (!pw) {
        meter.innerHTML = '';
        return;
      }
      const issues = validatePasswordStrength(pw);
      const score = 4 - issues.length;
      const pct = (score / 4) * 100;
      const barColor = score >= 4 ? 'bg-electric-lime' : score >= 2 ? 'bg-amber' : 'bg-coral';
      meter.innerHTML = `
        <div class="h-1.5 w-full rounded-full bg-dark-surface-container-highest overflow-hidden">
          <div class="h-full transition-all ${barColor}" style="width:${pct}%"></div>
        </div>
        <p class="mt-1.5 text-label-sm ${score >= 4 ? 'text-electric-lime' : 'text-dark-on-surface-variant'}">
          ${issues.length ? `Needs: ${esc(issues.join(', '))}` : 'Strong password ready'}
        </p>
      `;
    };
    pwInput.addEventListener('input', renderMeter);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      showFormError(errBox, '');
      const name = form.name.value.trim();
      const email = form.email.value.trim();
      const password = form.password.value;
      const confirm = form.confirmPassword.value;

      if (name.length < 2) return showFormError(errBox, 'Display name must be at least 2 characters.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showFormError(errBox, 'Enter a valid email address.');
      const issues = validatePasswordStrength(password);
      if (issues.length) return showFormError(errBox, `Password needs: ${issues.join(', ')}.`);
      if (password !== confirm) return showFormError(errBox, 'Passwords do not match.');

      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating account...';
      try {
        const res = await api('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ name, email, password, avatar: localStorage.getItem('qa_avatar') || 'kaelen' }),
        });
        if (!res.ok) {
          showFormError(errBox, res.error || 'Could not create account.');
          submitBtn.disabled = false;
          submitBtn.textContent = 'Create Open-Source Account';
          return;
        }
        const nextParam = new URLSearchParams(location.search).get('next');
        const safeNext = nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/library';
        toast('Account created! Redirecting...', 'success');
        location.href = safeNext;
      } catch {
        showFormError(errBox, 'Network error while creating account.');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Create Open-Source Account';
      }
    });
  }

  function initForgotPassword() {
    const form = document.getElementById('forgot-form');
    if (!form) return;
    const msgBox = document.getElementById('forgot-msg');
    const submitBtn = document.getElementById('forgot-submit');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = form.email.value.trim();
      if (!email) return;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Sending instructions...';
      const res = await api('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
      msgBox.classList.remove('hidden');
      msgBox.textContent = res.message || 'If an account with that email exists, password reset instructions have been sent.';
      submitBtn.disabled = false;
      submitBtn.textContent = 'Send Reset Link';
    });
  }

  function initResetPassword() {
    const form = document.getElementById('reset-form');
    if (!form) return;
    const params = new URLSearchParams(location.search);
    const token = params.get('token') || '';
    const errBox = document.getElementById('reset-error');
    const doneBox = document.getElementById('reset-success');
    const submitBtn = document.getElementById('reset-submit');

    if (!token || token.length < 16) {
      showFormError(errBox, 'Missing or invalid password reset token. Please request a new reset link.');
      submitBtn.disabled = true;
      return;
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      showFormError(errBox, '');
      const password = form.password.value;
      const confirm = form.confirmPassword.value;
      const issues = validatePasswordStrength(password);
      if (issues.length) return showFormError(errBox, `Password needs: ${issues.join(', ')}.`);
      if (password !== confirm) return showFormError(errBox, 'Passwords do not match.');

      submitBtn.disabled = true;
      submitBtn.textContent = 'Updating password...';
      const res = await api('/api/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, password }) });
      if (!res.ok) {
        showFormError(errBox, res.error || 'Could not reset password.');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Update Password';
        return;
      }
      form.classList.add('hidden');
      doneBox.classList.remove('hidden');
      doneBox.innerHTML = `${esc(res.message || 'Password updated.')} <a href="/login" class="underline font-bold text-electric-lime ml-1">Sign in now</a>.`;
    });
  }

  function initVerifyEmail() {
    const statusBox = document.getElementById('verify-status');
    if (!statusBox) return;
    const token = new URLSearchParams(location.search).get('token') || '';
    if (!token) {
      statusBox.innerHTML = `<p class="text-coral font-semibold">No verification token found in link.</p><a href="/" class="mt-4 inline-block rounded-lg bg-electric-lime px-4 py-2 font-bold text-dark-on-primary">Go Home</a>`;
      return;
    }
    api('/api/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }) }).then((res) => {
      if (res.ok) {
        statusBox.innerHTML = `<span class="material-symbols-outlined text-4xl text-electric-lime">verified</span><h2 class="mt-3 font-display text-headline-md font-bold text-warm-white">Email Verified</h2><p class="mt-2 text-body-md text-dark-on-surface-variant">${esc(res.message || 'Your account is verified.')}</p><a href="/library" class="mt-6 inline-block rounded-lg bg-electric-lime px-5 py-2.5 font-bold text-dark-on-primary">Open Studio Library</a>`;
      } else {
        statusBox.innerHTML = `<span class="material-symbols-outlined text-4xl text-coral">error</span><h2 class="mt-3 font-display text-headline-md font-bold text-warm-white">Verification Failed</h2><p class="mt-2 text-body-md text-dark-on-surface-variant">${esc(res.error || 'Link invalid or expired.')}</p><a href="/profile" class="mt-6 inline-block rounded-lg border border-dark-outline-variant px-5 py-2.5 font-semibold text-warm-white">Go to Profile to Resend</a>`;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initLogin();
    initRegister();
    initForgotPassword();
    initResetPassword();
    initVerifyEmail();
  });
})();
