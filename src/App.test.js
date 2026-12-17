import { render, screen } from '@testing-library/react';
import App from './App';

test.each(['/mypage', '/chat'])('unauthenticated users are redirected from %s to login', (path) => {
  localStorage.clear();
  window.history.replaceState({}, '', path);
  render(<App />);
  expect(window.location.pathname).toBe('/login');
  expect(screen.getByPlaceholderText(/비밀번호/)).toBeInTheDocument();
});

test('authenticated users can open chat without making a generation request', () => {
  localStorage.setItem('token', 'test-jwt');
  window.history.replaceState({}, '', '/chat');
  render(<App />);
  expect(screen.getByRole('heading', { name: 'AI 채팅' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '콘텐츠 홈' })).toHaveAttribute('href', '/home');
  expect(screen.getByRole('button', { name: '전송' })).toBeDisabled();
});

test('session expiry from chat keeps a login explanation when the chat session unmounts', async () => {
  localStorage.setItem('token', 'test-jwt');
  window.history.replaceState({}, '', '/chat');
  render(<App />);
  const { act } = require('@testing-library/react');
  await act(async () => {
    localStorage.removeItem('token');
    window.dispatchEvent(new CustomEvent('auth:expired', { detail: { message: '세션이 만료되었습니다. 다시 로그인해주세요.' } }));
  });
  expect(window.location.pathname).toBe('/login');
  expect(screen.getByText(/다시 로그인/)).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'AI 채팅' })).not.toBeInTheDocument();
});
