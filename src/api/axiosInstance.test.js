import axiosInstance from './axiosInstance';

beforeEach(() => localStorage.setItem('token', 'existing-token'));

test.each([400, 403, 409, 500])('HTTP %s preserves the session', async (status) => {
  const expired = jest.fn();
  window.addEventListener('auth:expired', expired);
  try {
    await expect(axiosInstance.get('/user/nickname', {
      adapter: (config) => Promise.reject({ config, response: { status } }),
    })).rejects.toMatchObject({ response: { status } });
    expect(localStorage.getItem('token')).toBe('existing-token');
    expect(expired).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('auth:expired', expired);
  }
});

test.each(['/user/me', '/users/private'])('401 from %s expires the session', async (url) => {
  const expired = jest.fn();
  window.addEventListener('auth:expired', expired);
  try {
    await expect(axiosInstance.get(url, {
      adapter: (config) => Promise.reject({ config, response: { status: 401 } }),
    })).rejects.toBeDefined();
    expect(localStorage.getItem('token')).toBeNull();
    expect(expired).toHaveBeenCalledTimes(1);
  } finally {
    window.removeEventListener('auth:expired', expired);
  }
});

test.each(['/login', '/users', '/public/phone/verify'])('401 from %s preserves the session', async (url) => {
  await expect(axiosInstance.post(url, {}, {
    adapter: (config) => Promise.reject({ config, response: { status: 401 } }),
  })).rejects.toBeDefined();
  expect(localStorage.getItem('token')).toBe('existing-token');
});
