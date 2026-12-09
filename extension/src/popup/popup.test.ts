// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('extension popup sign-in', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('keeps the login form active when the extension session is unauthenticated', async () => {
    document.body.innerHTML = `
      <button id="open-chat-btn"></button>
      <button id="send-job-to-chat-btn"></button>
      <section id="auth-section"><div id="login-error"></div>
        <form id="login-form"><input id="login-email"><input id="login-pass" type="password"><button type="submit">Connect Workspace</button></form>
      </section>
      <section id="main-section"></section>
    `;
    const sendMessage = vi.fn(async (message: { type: string }) => {
      if (message.type === 'GET_AUTH_STATUS') return { authenticated: false };
      if (message.type === 'LOGIN') return { success: false, error: 'Synthetic sign-in rejected.' };
      return { success: false };
    });
    vi.stubGlobal('chrome', {
      tabs: { query: vi.fn().mockResolvedValue([]) },
      runtime: { sendMessage }
    });

    vi.resetModules();
    await import('./popup');
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    const email = document.querySelector<HTMLInputElement>('#login-email')!;
    const password = document.querySelector<HTMLInputElement>('#login-pass')!;
    const form = document.querySelector<HTMLFormElement>('#login-form')!;
    email.value = 'popup-test@example.test';
    password.value = 'synthetic-only';
    const submitted = new Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(submitted);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(submitted.defaultPrevented).toBe(true);
    expect(sendMessage).toHaveBeenCalledWith({ type: 'LOGIN', email: 'popup-test@example.test', password: 'synthetic-only' });
    expect(password.value).toBe('');
    expect(document.querySelector('#login-error')?.textContent).toBe('Synthetic sign-in rejected.');
  });
});
