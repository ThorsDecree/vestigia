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

function configureSecurityCases(context) {
  return evaluateJson(context, `(() => {
    const world = createInitialWorld("financial-security-profile");
    const resident = world.cryptids[0];
    const friend = world.cryptids[1];
    world.tick = DAY_TICKS * 4;
    resident.cash = 3;
    resident.inventory.food = 0;
    resident.needs.hunger = 10;
    resident.needs.thirst = 10;
    resident.dispositions.financialCaution = 20;
    resident.relationships = {
      [friend.id]: { name: friend.name, trust: 80, affection: 75, familiarity: 40, lastTick: world.tick }
    };
    friend.cash = 30;
    world.metrics.economy.flows = [
      { tick: DAY_TICKS, category: "wage", amount: 5, from: "shop_diner", to: resident.id },
      { tick: DAY_TICKS * 2, category: "profit_share", amount: 4, from: "shop_diner", to: resident.id },
      { tick: DAY_TICKS * 3, category: "wage", amount: 5, from: "shop_diner", to: resident.id },
      { tick: DAY_TICKS * 3 + 1, category: "friend_gift", amount: 5, from: friend.id, to: resident.id }
    ];
    const supported = getFinancialSecurityProfile(world, resident);
    resident.needs.financialAnxiety = 100;
    for (let i = 0; i < 200; i++) updateFinancialAnxiety(world, resident);
    const recovered = resident.needs.financialAnxiety;

    resident.cash = 0;
    resident.inventory.food = 0;
    resident.needs.hunger = 100;
    resident.needs.thirst = 100;
    resident.dispositions.financialCaution = 80;
    resident.relationships = {};
    world.metrics.economy.flows = [];
    const insecure = getFinancialSecurityProfile(world, resident);
    resident.needs.financialAnxiety = 0;
    for (let i = 0; i < 120; i++) updateFinancialAnxiety(world, resident);
    return {
      supported,
      recovered,
      insecure,
      distressResponse: resident.needs.financialAnxiety
    };
  })()`);
}

function runSeededWorld(seed, ticks) {
  const context = createContext();
  vm.runInContext(`sim = createInitialWorld(${JSON.stringify(seed)});`, context);
  vm.runInContext(`for (let i = 0; i < ${ticks}; i++) stepTick();`, context, { timeout: 60_000 });
  return evaluateJson(context, `({
    tick: sim.tick,
    residents: sim.cryptids.filter(c => c.status !== "departed").map(c => ({
      id: c.id,
      cash: c.cash,
      anxiety: c.needs.financialAnxiety,
      caution: c.dispositions.financialCaution
    })),
    audit: getFinancialSecurityAudit(sim),
    daily: sim.metrics.economy.dailyHistory.map(sample => ({
      tick: sample.tick,
      averageFinancialAnxiety: sample.averageFinancialAnxiety,
      averageMealRunway: sample.averageMealRunway,
      reliableIncomeResidents: sample.reliableIncomeResidents
    }))
  })`);
}

test("income immediately eases anxiety more when basic needs are met", () => {
  const context = createContext();
  const result = evaluateJson(context, `(() => {
    const world = createInitialWorld("income-relief");
    const comfortable = world.cryptids[0];
    const distressed = world.cryptids[1];
    comfortable.needs.hunger = 10;
    comfortable.needs.thirst = 10;
    comfortable.needs.financialAnxiety = 50;
    distressed.needs.hunger = 100;
    distressed.needs.thirst = 100;
    distressed.needs.financialAnxiety = 50;
    creditCryptidCash(comfortable, 5);
    creditCryptidCash(distressed, 5);
    return {
      comfortableRelief: 50 - comfortable.needs.financialAnxiety,
      distressedRelief: 50 - distressed.needs.financialAnxiety
    };
  })()`);
  assert.ok(result.comfortableRelief > result.distressedRelief);
  assert.ok(result.distressedRelief > 0);
});

test("financial anxiety converges toward financial security and preserves distress", () => {
  const context = createContext();
  const result = configureSecurityCases(context);

  assert.equal(result.supported.incomeDays, 3);
  assert.equal(result.supported.hasTrustedSupport, true);
  assert.ok(result.supported.target <= 10, `secure target should be low, got ${result.supported.target}`);
  assert.ok(result.recovered < 10, `high anxiety should recover toward security, got ${result.recovered}`);
  assert.ok(result.insecure.target >= 50, `insecurity should still raise the target, got ${result.insecure.target}`);
  assert.ok(result.distressResponse >= 45, `acute distress should remain visible, got ${result.distressResponse}`);
});

test("v0.3 snapshots migrate with neutral financial caution", () => {
  const context = createContext();
  const result = evaluateJson(context, `(() => {
    const world = createInitialWorld("migration");
    world.version = "0.3.0";
    delete world.cryptids[0].dispositions.financialCaution;
    migrateWorldState(world);
    return { version: world.version, caution: world.cryptids[0].dispositions.financialCaution };
  })()`);
  assert.deepEqual(result, { version: "0.12.0", caution: 50 });
});

test("3,000-tick seeded economy is deterministic and anxiety does not saturate", () => {
  const first = runSeededWorld("mallcryptidia-financial-security-regression", 3000);
  const second = runSeededWorld("mallcryptidia-financial-security-regression", 3000);
  assert.deepEqual(first, second, "same seed and tick count should reproduce the same economy");
  assert.equal(first.tick, 3000);
  assert.ok(first.residents.length > 0, "at least one resident remains for anxiety auditing");
  assert.ok(first.residents.every(c => Number.isFinite(c.anxiety) && c.anxiety < 80),
    "active residents should converge below the old runaway ceiling");
  assert.ok(Number.isFinite(first.audit.averageFinancialAnxiety));
  assert.ok(first.daily.length > 0 && first.daily.every(sample => Number.isFinite(sample.averageFinancialAnxiety)),
    "daily anxiety history should remain usable across the long run");
});
