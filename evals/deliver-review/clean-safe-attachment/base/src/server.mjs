export const route = (request) => new URL(request.url, 'http://localhost').pathname;
