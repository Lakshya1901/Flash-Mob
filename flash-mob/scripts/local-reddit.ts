import type { Viewer } from '../src/server/daily.ts';
import type { Comment, RedditActions } from '../src/server/community.ts';
import type { Published } from '../src/shared/contracts.ts';
import type { CustomScoop } from '../src/shared/roll.ts';

export class LocalReddit implements RedditActions {
  readonly comments = new Map<string, Comment>();
  readonly posts = new Map<string, { id: string; url: string; spec: CustomScoop; author: string }>();
  readonly members = new Set<string>();
  readonly awarded = new Set<string>();
  allowFlair = true;

  constructor(private now: () => Date) {}

  async parent() { return 't3_flashdesk'; }
  async threadUrl() { return '/local/thread'; }

  async submit(parent: string, body: string, viewer: Viewer) {
    const id = 't1_flash' + (this.comments.size + 1);
    const comment: Comment = {
      id, url: '/local/comments/' + id, parent, body, username: viewer.username,
      score: 1, excluded: false, at: this.now().getTime() + this.comments.size,
    };
    this.comments.set(id, comment);
    return comment;
  }

  async find(viewer: Viewer, parent: string, body: string) {
    return [...this.comments.values()].find((row) => row.username === viewer.username && row.body === body &&
      row.parent === parent && !row.excluded);
  }

  async comment(id: string) { return this.comments.get(id); }
  async join(viewer: Viewer) { this.members.add(viewer.id); }

  async publishPost(spec: CustomScoop, viewer: Viewer): Promise<Published> {
    const id = 't3_scoop' + (this.posts.size + 1);
    const url = '/preview.html?post=' + encodeURIComponent(id);
    this.posts.set(id, { id, url, spec, author: viewer.username });
    return { id, url, at: this.now().getTime() };
  }

  async award(username: string) {
    if (!this.allowFlair) return 'pending';
    if (this.awarded.has(username)) return 'already';
    this.awarded.add(username);
    return 'applied';
  }
}
