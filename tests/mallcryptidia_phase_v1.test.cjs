const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "..", "sims", "mallcryptida.html"), "utf8");
const match = html.match(/<script>([\s\S]*?)<\/script>/);
assert.ok(match, "Mallcryptidia inline simulation script is present");
const simulationScript = match[1];

function createContext() {
  const document = {
    readyState: "loading",
    addEventListener() {}
  };
  const context = vm.createContext({
    console,
    document,
    window: {},
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval
  });
  vm.runInContext(simulationScript, context, { timeout: 10_000 });
  return context;
}

function evaluateJson(context, expression) {
  return JSON.parse(vm.runInContext(`JSON.stringify(${expression})`, context));
}

test("v0.4 relationship records migrate additively and preserve prior values", () => {
  const context = createContext();
  const result = evaluateJson(context, `(() => {
    const world = createInitialWorld("relationship-migration");
    const [resident, friend] = world.cryptids;
    world.version = "0.4.0";
    resident.relationships[friend.id] = {
      name: friend.name,
      trust: 82,
      affection: 71,
      familiarity: 39,
      lastTick: 123
    };
    resident.memories = [{ tick: 123, roomId: "atrium", type: "care", outcome: "Old memory", otherId: friend.id }];
    migrateWorldState(world);
    const relation = resident.relationships[friend.id];
    return {
      version: world.version,
      trust: relation.trust,
      affection: relation.affection,
      familiarity: relation.familiarity,
      lastTick: relation.lastTick,
      affinity: relation.affinity,
      attraction: relation.attraction,
      attachment: relation.attachment,
      moments: relation.moments,
      memory: resident.memories[0]
    };
  })()`);
  assert.equal(result.version, "0.12.0");
  assert.equal(result.trust, 82);
  assert.equal(result.affection, 71);
  assert.equal(result.familiarity, 39);
  assert.equal(result.lastTick, 123);
  assert.ok(result.affinity >= 0 && result.affinity <= 100);
  assert.equal(result.attraction, 0, "migration does not infer attraction from friendship");
  assert.equal(result.attachment, 0);
  assert.deepEqual(result.moments, []);
  assert.equal(result.memory.outcome, "Old memory");
});

test("shared relational moments stay bounded, two-sided, and independent from attraction", () => {
  const context = createContext();
  const result = evaluateJson(context, `(() => {
    const world = createInitialWorld("relationship-moments");
    const [a, b, stranger] = world.cryptids;
    for (let tick = 1; tick <= 12; tick++) {
      recordRelationshipMoment(a, b, tick, "atrium", "chat", "Moment " + tick + " with " + b.name, "Moment " + tick + " with " + a.name, {
        affinity: 0.5,
        attachmentA: 1,
        attachmentB: 1.5
      });
    }
    const relation = a.relationships[b.id];
    const reciprocal = b.relationships[a.id];
    const connectedPull = relationshipPull(a, b, 12);
    const strangerPull = relationshipPull(a, stranger, 12);
    return {
      attraction: relation.attraction,
      moments: relation.moments,
      reciprocalMoments: reciprocal.moments,
      attachment: relation.attachment,
      effectiveAttachmentAfterTenDays: effectiveRelationshipAttachment(relation, 12 + DAY_TICKS * 10),
      connectedPull,
      strangerPull,
      recent: relationshipRecency(relation, 12),
      old: relationshipRecency(relation, 12 + DAY_TICKS * 30)
    };
  })()`);
  assert.equal(result.attraction, 0);
  assert.equal(result.moments.length, 8);
  assert.equal(result.moments[0].tick, 12);
  assert.equal(result.moments[7].tick, 5);
  assert.equal(result.reciprocalMoments.length, 8);
  assert.ok(result.attachment > 0);
  assert.ok(result.effectiveAttachmentAfterTenDays < result.attachment);
  assert.ok(result.connectedPull > result.strangerPull);
  assert.equal(result.recent, 1);
  assert.equal(result.old, 0);
});

test("social pull uses compatibility and bond strength to bias voluntary partner choice", () => {
  const context = createContext();
  const result = evaluateJson(context, `(() => {
    const world = createInitialWorld("relationship-pull");
    const [a, friend, other] = world.cryptids;
    ensureRelationship(a, friend, 0);
    a.relationships[friend.id].affinity = 96;
    a.relationships[friend.id].familiarity = 90;
    a.relationships[friend.id].attachment = 70;
    ensureRelationship(a, other, 0);
    a.relationships[other.id].affinity = 45;
    a.relationships[other.id].familiarity = 8;
    a.relationships[other.id].attachment = 0;
    let friendChoices = 0;
    for (let i = 0; i < 1000; i++) {
      if (pickSocialPartner(world, a, [friend, other]).id === friend.id) friendChoices++;
    }
    return {
      friendPull: relationshipPull(a, friend, 0),
      otherPull: relationshipPull(a, other, 0),
      friendChoices
    };
  })()`);
  assert.ok(result.friendPull > result.otherPull);
  assert.ok(result.friendChoices > 550, `established friend should be selected more often, got ${result.friendChoices}/1000`);
});

test("Project Glitter cues use recent recorded activity and render without changing the sim", () => {
  const context = createContext();
  const result = evaluateJson(context, `(() => {
    const world = createInitialWorld("glitter-observation");
    const resident = world.cryptids[0];
    resident.status = "socializing";
    resident.recentActions = [{ tick: 0, action: "buy_foodcourt_food", roomId: resident.location }];
    sim = world;
    const before = JSON.stringify(world);
    const rngBefore = world.rngState;
    const cue = getGlitterCue(resident, world.tick);
    const staleActivity = getGlitterActivity(resident, 4);

    const drawingContext = new Proxy({}, {
      get(target, property) {
        if (property === "measureText") return () => ({ width: 0 });
        return () => {};
      },
      set() { return true; }
    });
    const canvas = {
      width: 0,
      height: 0,
      getBoundingClientRect() { return { width: 860, height: 515, left: 0, top: 0 }; },
      getContext() { return drawingContext; }
    };
    document.getElementById = id => id === "mall-canvas" ? canvas : null;
    renderMallCanvas();
    return {
      cue,
      staleActivity,
      unchanged: before === JSON.stringify(world),
      rngUnchanged: rngBefore === world.rngState
    };
  })()`);
  assert.deepEqual(result.cue, { speech: true, activity: "food" });
  assert.equal(result.staleActivity, null);
  assert.equal(result.unchanged, true);
  assert.equal(result.rngUnchanged, true);
  assert.match(html, /aria-describedby="glitter-legend"/);
  assert.match(html, /id="glitter-legend"/);
});


test("a declined invitation is remembered without a positive recency pull", () => {
  const context = createContext();
  const result = evaluateJson(context, `(() => {
    const world = createInitialWorld("declined-memory");
    const [a, b] = world.cryptids;
    const baseline = relationshipPull(a, b, 10);
    recordRelationshipMoment(a, b, 10, "atrium", "declined", "They declined my invitation", "I declined their invitation", { positive: false });
    return {
      baseline,
      afterDecline: relationshipPull(a, b, 10),
      recency: relationshipRecency(a.relationships[b.id], 10),
      attachment: effectiveRelationshipAttachment(a.relationships[b.id], 10),
      recorded: a.relationships[b.id].moments[0].type
    };
  })()`);
  assert.equal(result.afterDecline - result.baseline, 0.125, "only the expected familiarity from a real encounter remains");
  assert.equal(result.recency, 0);
  assert.equal(result.attachment, 0);
  assert.equal(result.recorded, "declined");
});
