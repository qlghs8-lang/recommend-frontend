import { render, screen } from '@testing-library/react';
import App from './App';

test('unauthenticated users are redirected from a protected page to login', () => {
  localStorage.clear();
  window.history.replaceState({}, '', '/mypage');
  render(<App />);
  expect(window.location.pathname).toBe('/login');
  expect(screen.getByPlaceholderText(/비밀번호/)).toBeInTheDocument();
});
