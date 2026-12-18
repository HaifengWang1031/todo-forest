// The species picker: the dial's centre tree opens it, choosing a style
// persists and repaints, a running session locks its species, and the forest
// keeps each grown or withered tree's own species.
import test from "node:test";
import assert from "node:assert/strict";
import { bootPanel, callVal, click, findById, imagePaths, textOf, walk } from "./helpers.mjs";

const TILES = [
  "botanical", "geometric", "storybook", "folk", "conifer", "almanac", "dream", "papercut",
  "pine", "willow", "baobab", "ginkgo", "maple", "cherry", "wisteria", "bamboo",
  "sunflower", "ghost", "moon", "treehouse", "oak",
];
const NAMES = [
  "植物标本", "几何扁平", "繁茂绘本", "民间纹样", "层叠松柏", "经典自然树", "奇幻梦树", "剪纸剪影",
  "云片松", "垂柳", "猴面包树", "银杏", "枫树", "樱花树", "紫藤", "翠竹",
  "向日葵", "幽灵蘑菇", "星月树", "树屋", "经典橡树",
];

test("species picker: the dial tree opens a grid of 21 trees below it, and choosing one persists it", async () => {
  const { panel, cx, saved, cleanup } = await bootPanel("species-pick");
  let root = panel.render(cx);
  assert.ok(imagePaths(root).includes("mods/todo-forest/art/plant-sapling.svg"), "defaults to the classic sapling");
  const trigger = findById(root, "tf-species-trigger");
  assert.equal(trigger.tooltipText, null, "the tree has no hover tooltip");
  assert.equal(callVal(trigger, "hover"), undefined, "the tree has no hover background");
  assert.equal(callVal(trigger, "bg"), undefined, "the tree keeps its transparent face");
  assert.equal(callVal(trigger, "accessibility_label"), "更换树种，当前：经典橡树");
  assert.ok(!findById(root, "tf-species-panel"), "the picker starts closed");
  let guard = null;
  let pop = null;
  walk(root, (n) => {
    if ((n._children || []).some((c) => c && c.tag === "popover")) guard = n;
    if (!pop && n.tag === "popover") pop = n;
  });
  assert.ok(guard && guard.handlers.mouseDown.left, "the trigger sits in a press guard above the dial");
  assert.ok(pop, "the trigger lives in a popover");
  assert.equal(pop.anchorValue, "top_center", "the panel pins its top edge under the tree box");
  const stopped = cx.stopped;
  guard.handlers.mouseDown.left({}, cx);
  assert.equal(cx.stopped, stopped + 1, "pressing the tree does not reach the dial's drag handler");
  assert.equal(panel.minutes, 25);

  click(root, "tf-species-trigger", cx);
  assert.equal(panel.ui.speciesOpen, true);
  root = panel.render(cx);
  const picker = findById(root, "tf-species-panel");
  assert.ok(picker, "the popover content is open");
  assert.match(textOf(picker), /选择树种/);
  for (const [i, id] of TILES.entries()) {
    assert.ok(findById(root, "tf-species-" + id), "tile " + id);
    assert.match(textOf(picker), new RegExp(NAMES[i]));
  }
  for (const id of ["almanac", "pine", "treehouse"]) {
    assert.ok(
      imagePaths(findById(root, "tf-species-" + id)).includes("mods/todo-forest/art/plants/" + id + "/plant-tree.svg"),
      "each tile previews its mature tree: " + id,
    );
  }
  assert.equal(callVal(findById(root, "tf-species-oak"), "bg"), "color:selected");
  assert.equal(callVal(findById(root, "tf-species-oak"), "border_color"), "color:accent");
  assert.equal(callVal(findById(root, "tf-species-almanac"), "border_color"), "color:border");

  click(root, "tf-species-almanac", cx);
  assert.equal(panel.state.settings.species, "almanac");
  assert.equal(panel.ui.speciesOpen, false);
  await panel.store.whenSaved();
  assert.equal((await saved()).settings.species, "almanac");

  root = panel.render(cx);
  assert.ok(!findById(root, "tf-species-panel"));
  assert.equal(callVal(findById(root, "tf-species-trigger"), "accessibility_label"), "更换树种，当前：经典自然树");
  const paths = imagePaths(root);
  assert.ok(paths.includes("mods/todo-forest/art/plants/almanac/plant-sapling.svg"));
  assert.ok(!paths.includes("mods/todo-forest/art/plant-sapling.svg"));
  await cleanup();
});

test("species picker: Escape and the popover close dismiss it, and a session keeps its chosen species", async () => {
  const { panel, cx, saved, cleanup } = await bootPanel("species-flow");
  let root = panel.render(cx);
  click(root, "tf-species-trigger", cx);
  root = panel.render(cx);
  assert.ok(findById(root, "tf-species-panel"));
  findById(root, "tf-root").handlers.keyDown[0]({ keystroke: "escape" }, cx);
  assert.equal(panel.ui.speciesOpen, false);
  root = panel.render(cx);
  assert.ok(!findById(root, "tf-species-panel"));

  click(root, "tf-species-trigger", cx);
  root = panel.render(cx);
  let pop = null;
  walk(root, (n) => {
    if (!pop && n.tag === "popover") pop = n;
  });
  assert.ok(pop && typeof pop.onChange === "function");
  pop.onChange(false, cx);
  assert.equal(panel.ui.speciesOpen, false);

  root = panel.render(cx);
  click(root, "tf-species-trigger", cx);
  root = panel.render(cx);
  click(root, "tf-species-dream", cx);
  assert.equal(panel.state.settings.species, "dream");

  root = panel.render(cx);
  click(root, "tf-species-trigger", cx);
  root = panel.render(cx);
  assert.ok(findById(root, "tf-species-panel"));
  click(root, "tf-start", cx);
  assert.equal(panel.ui.speciesOpen, false, "starting a session closes the picker");
  assert.equal(panel.state.active.species, "dream");
  root = panel.render(cx);
  assert.ok(!findById(root, "tf-species-trigger"), "the dial is replaced by the running card");
  assert.ok(imagePaths(root).includes("mods/todo-forest/art/plants/dream/plant-seedling.svg"));

  panel.state.active.endsAt = Date.now() - 1;
  panel.tick(cx);
  root = panel.render(cx);
  assert.equal(panel.state.sessions.at(-1).species, "dream");
  assert.ok(imagePaths(root).includes("mods/todo-forest/art/plants/dream/plant-sapling.svg"));

  click(root, "tf-again", cx);
  root = panel.render(cx);
  click(root, "tf-species-trigger", cx);
  root = panel.render(cx);
  click(root, "tf-species-papercut", cx);
  root = panel.render(cx);
  click(root, "tf-start", cx);
  root = panel.render(cx);
  click(root, "tf-giveup", cx);
  root = panel.render(cx);
  click(root, "tf-giveup-yes", cx);
  root = panel.render(cx);
  const withered = panel.state.sessions.at(-1);
  assert.equal(withered.species, "papercut");
  assert.equal(withered.result, "withered");
  assert.ok(
    imagePaths(root).includes("mods/todo-forest/art/plants/papercut/plant-withered.svg"),
    "the withered forest keeps the tree species",
  );
  assert.ok(
    imagePaths(root).includes("mods/todo-forest/art/plants/dream/plant-sapling.svg"),
    "a grown tree of another species stays in today's forest",
  );
  await panel.store.whenSaved();
  const st = await saved();
  assert.deepEqual(st.sessions.map((s) => s.species), ["dream", "papercut"]);
  await cleanup();
});

test("species picker follows the language, and a saved species is restored on load", async () => {
  const { panel, cx, cleanup } = await bootPanel("species-en", {
    state: { settings: { lang: "en", species: "almanac" } },
  });
  let root = panel.render(cx);
  assert.equal(callVal(findById(root, "tf-species-trigger"), "accessibility_label"), "Change tree, now: Forest Almanac");
  assert.ok(imagePaths(root).includes("mods/todo-forest/art/plants/almanac/plant-sapling.svg"));
  click(root, "tf-species-trigger", cx);
  root = panel.render(cx);
  const picker = findById(root, "tf-species-panel");
  assert.match(textOf(picker), /Choose a tree/);
  assert.match(textOf(picker), /Forest Almanac/);
  assert.match(textOf(picker), /Cloud Pine/);
  assert.match(textOf(picker), /Ghost Mushroom/);
  assert.match(textOf(picker), /Classic Oak/);
  assert.doesNotMatch(textOf(picker), /[\u4e00-\u9fff]/);
  await cleanup();
});
