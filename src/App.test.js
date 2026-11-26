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
