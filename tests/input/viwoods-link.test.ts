import { beforeEach, describe, expect, it } from "vitest";
import {
  COMPANION_APP,
  COMPANION_PROTOCOL,
  ViwoodsLink,
  type ViwoodsTransport,
  STATE_REFRESH_MS,
  STATE_TTL_MS,
  companionVersion,
} from "../../src/input/viwoods-link";
import { PREVIEW_OFF, type PreviewState } from "../../src/input/fast-ink";

const HELLO = { app: COMPANION_APP, version: "0.1.0", protocol: COMPANION_PROTOCOL, ready: true };

/** A companion that answers as told, and remembers what it was sent. */
class FakeCompanion implements ViwoodsTransport {
  hello: unknown = HELLO;
  failPosts = false;
  readonly posts: Array<{ path: string; body: unknown }> = [];

  get(): Promise<unknown> {
    return this.hello === null ? Promise.reject(new Error("refused")) : Promise.resolve(this.hello);
  }

  post(path: string, body: unknown): Promise<unknown> {
    this.posts.push({ path, body });
    return this.failPosts ? Promise.reject(new Error("refused")) : Promise.resolve({ ok: true });
  }
}

const PAGE: PreviewState = { regions: [[0, 348, 1440, 1920]], color: "#000000", width: 4.2 };

/** Let rejected sends land. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

let fake: FakeCompanion;
let clock: number;
let link: ViwoodsLink;

beforeEach(() => {
  fake = new FakeCompanion();
  clock = 1000;
  link = new ViwoodsLink(fake, () => clock);
});

describe("companionVersion", () => {
  it("reads a companion's hello", () => {
    expect(companionVersion(HELLO)).toBe("0.1.0");
  });

  it("is null for anything else, or a companion that cannot draw", () => {
    expect(companionVersion(null)).toBeNull();
    expect(companionVersion("hello")).toBeNull();
    expect(companionVersion({ ...HELLO, app: "something-else" })).toBeNull();
    expect(companionVersion({ ...HELLO, protocol: 2 })).toBeNull();
    expect(companionVersion({ ...HELLO, ready: false })).toBeNull();
  });
});

describe("finding the companion", () => {
  it("is present once it answers", async () => {
    expect(link.present).toBe(false);
    expect(await link.probe()).toBe(true);
    expect(link.present).toBe(true);
    expect(link.report()).toMatchObject({ companion: "present", version: "0.1.0" });
  });

  it("is absent where nothing answers, and sends nothing", async () => {
    fake.hello = null;
    expect(await link.probe()).toBe(false);
    link.update(PAGE);
    link.clear([0, 0, 10, 10]);
    expect(fake.posts).toEqual([]);
    expect(link.report().companion).toBe("absent");
  });

  it("asks one question at a time", async () => {
    let asked = 0;
    const counting: ViwoodsTransport = {
      get: () => {
        asked++;
        return Promise.resolve(HELLO);
      },
      post: () => Promise.resolve({}),
    };
    const l = new ViwoodsLink(counting, () => 0);
    await Promise.all([l.probe(), l.probe(), l.probe()]);
    expect(asked).toBe(1);
  });
});

describe("keeping the companion told", () => {
  beforeEach(async () => {
    await link.probe();
  });

  it("sends a state with its time to live", () => {
    link.update(PAGE);
    expect(fake.posts).toEqual([{ path: "/v1/state", body: { ...PAGE, ttl: STATE_TTL_MS } }]);
  });

  it("does not repeat an unchanged state until it is due again", () => {
    link.update(PAGE);
    clock += STATE_REFRESH_MS - 1;
    link.update({ ...PAGE, regions: [[0, 348, 1440, 1920]] });
    expect(fake.posts).toHaveLength(1);
    clock += 1;
    link.update(PAGE);
    expect(fake.posts).toHaveLength(2);
  });

  it("sends a change at once", () => {
    link.update(PAGE);
    link.update({ ...PAGE, width: 8 });
    expect(fake.posts.map((p) => p.path)).toEqual(["/v1/state", "/v1/state"]);
  });

  it("says off once", () => {
    link.update(PAGE);
    link.off();
    clock += 10 * STATE_REFRESH_MS;
    link.update(PREVIEW_OFF);
    expect(fake.posts.map((p) => p.path)).toEqual(["/v1/state", "/v1/off"]);
  });

  it("clears a painted stroke's preview", () => {
    link.clear([10, 20, 30, 40]);
    expect(fake.posts).toEqual([{ path: "/v1/clear", body: { rects: [[10, 20, 30, 40]] } }]);
  });

  it("counts the companion gone once a send fails, until it is found again", async () => {
    fake.failPosts = true;
    link.update(PAGE);
    await settle();
    expect(link.present).toBe(false);
    expect(link.report()).toMatchObject({ companion: "absent", failures: 1, drawing: false });
    link.update({ ...PAGE, width: 9 });
    expect(fake.posts).toHaveLength(1);

    fake.failPosts = false;
    await link.probe();
    link.update(PAGE);
    expect(fake.posts.at(-1)?.path).toBe("/v1/state");
  });

  it("tells a companion found again where to draw, even if nothing changed", async () => {
    link.update(PAGE);
    await link.probe();
    link.update(PAGE);
    expect(fake.posts.map((p) => p.path)).toEqual(["/v1/state", "/v1/state"]);
  });
});
