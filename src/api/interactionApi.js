import axiosInstance from "./axiosInstance";

export const interactionApi = {
  view: (id, signal) => axiosInstance.post(`/api/interactions/${id}/view`, undefined, { signal, timeout: 15000 }),
  like: (id, signal) => axiosInstance.post(`/api/interactions/${id}/like`, undefined, { signal, timeout: 15000 }),
  dislike: (id, signal) => axiosInstance.post(`/api/interactions/${id}/dislike`, undefined, { signal, timeout: 15000 }),
  bookmark: (id, signal) => axiosInstance.post(`/api/interactions/${id}/bookmark`, undefined, { signal, timeout: 15000 }),
  state: (id, signal) => axiosInstance.get(`/api/interactions/${id}/state`, { signal, timeout: 15000 }),
};
