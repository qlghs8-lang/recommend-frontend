import axiosInstance from './axiosInstance';

beforeEach(() => localStorage.setItem('token', 'existing-token'));

test('an explicitly empty build-time API base uses the same origin', () => {
  const previous = process.env.REACT_APP_API_BASE_URL;
  try {
    process.env.REACT_APP_API_BASE_URL = '';
    jest.isolateModules(() => {
      expect(require('./axiosInstance').default.defaults.baseURL).toBe('');
    });
  } finally {
    if (previous === undefined) delete process.env.REACT_APP_API_BASE_URL;
    else process.env.REACT_APP_API_BASE_URL = previous;
  }
});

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

test('a late 401 from a previous login cannot clear the new session', async () => {
  let fail;
  const expired = jest.fn();
  window.addEventListener('auth:expired', expired);
  try {
    const pending = axiosInstance.get('/api/chat/rooms', {
      adapter: config => new Promise((resolve, reject) => { fail = () => reject({ config, response: { status: 401 } }); }),
    });
    // Let the request interceptor capture the old credential first.
    await new Promise(resolve => setTimeout(resolve, 0));
    localStorage.setItem('token', 'new-session');
    fail();
    await expect(pending).rejects.toBeDefined();
    expect(localStorage.getItem('token')).toBe('new-session');
    expect(expired).not.toHaveBeenCalled();
  } finally { window.removeEventListener('auth:expired', expired); }
});
