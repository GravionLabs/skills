import { createServer } from 'node:http';
import { Pool } from 'pg';
import { placeOrder } from './orders.js';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

createServer(async (request, response) => {
  let text = '';
  for await (const chunk of request) text += chunk;
  if (request.method === 'POST' && request.url === '/orders') {
    const input = JSON.parse(text);
    const result = await placeOrder(pool, input.customerId, input.lines);
    response.writeHead(result.status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(result.body ?? {}));
    return;
  }
  response.writeHead(404).end();
}).listen(8080);
