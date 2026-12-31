import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const feedback = {
  name: 'local-feedback',
  apply: 'serve',
  configureServer(server) {
    const folder = join(server.config.root, 'logs', 'feedback');
    server.middlewares.use(`${server.config.base}__feedback`, async (req, res) => {
      function finish(status) {
        res.writeHead(status).end();
      }
      if (req.method !== 'POST') return finish(405);
      if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
        || req.headers.origin !== `http://${req.headers.host}`
        || req.headers['content-type'] !== 'application/json') return finish(403);

      try {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 4 * 1024 * 1024) return finish(413);
          chunks.push(chunk);
        }
        const note = JSON.parse(Buffer.concat(chunks).toString());
        if (typeof note?.comment !== 'string' || !note.comment.trim() || note.comment.length > 2000
          || !Array.isArray(note.marks) || typeof note.screen !== 'string'
          || (note.image !== null && (typeof note.image !== 'string'
            || !note.image.startsWith('data:image/jpeg;base64,/9j/')))) return finish(400);

        await mkdir(folder, { recursive: true });
        const image = note.image ? `${randomUUID()}.jpg` : null;
        if (image) await writeFile(join(folder, image), Buffer.from(note.image.split(',')[1], 'base64'));
        const entry = {
          time: new Date().toISOString(), screen: note.screen, comment: note.comment,
          viewport: note.viewport, marks: note.marks, image
        };
        await appendFile(join(folder, 'notes.jsonl'), JSON.stringify(entry) + '\n');
        finish(204);
      } catch (error) {
        if (error instanceof SyntaxError) return finish(400);
        server.config.logger.error(`Could not save feedback: ${error}`);
        finish(500);
      }
    });
  }
};
