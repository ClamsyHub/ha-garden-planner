import { describe, it, expect } from "vitest";
import { emptyTables, type Entity } from "../src/types";
import {
  preset,
  resizeLayout,
  usable,
  warnings,
  toData,
  seedNeeds,
  type Layout,
  type Planting,
} from "../src/bed-geometry";
const entity = (id: string, data: Entity["data"]): Entity => ({
  id,
  data,
  revision: 1,
  created_at: "",
  updated_at: "",
});
const layout: Layout = {
  location_id: "bed",
  width_cm: 300,
  height_cm: 200,
  outline: preset("rectangle", 300, 200),
  holes: [],
  rotation_years: 3,
  neighbor_distance_cm: 100,
};
const planting = (plant = "a", patch: Partial<Planting> = {}): Planting => ({
  layout_id: "l",
  plant_id: plant,
  start_date: "2027-03-01",
  end_date: "2027-05-31",
  x_cm: 30,
  y_cm: 30,
  plant_count: 1,
  columns: 1,
  spacing_cm: 40,
  row_spacing_cm: 50,
  state: "planned",
  family_snapshot: "Fabaceae",
  ...patch,
});
describe("metric bed planning", () => {
  it("keeps resized 230 × 150 cm contours within strict server bounds", () => {
    const original: Layout = {
      ...layout,
      height_cm: 150,
      outline: preset("rectangle", 300, 150),
      holes: [
        [
          [210, 30],
          [240, 30],
          [240, 60],
          [210, 60],
        ],
      ],
    };
    // The old coordinate * (new / old) expression produced 230.00000000000003.
    expect(300 * (230 / 300)).toBeGreaterThan(230);
    const resized = resizeLayout(original, "width_cm", 230);
    expect(resized.outline).toEqual(preset("rectangle", 230, 150));
    expect(resized.holes[0]?.[0]).toEqual([161, 30]);
    expect(original.outline).toEqual(preset("rectangle", 300, 150));
    expect(original.holes[0]?.[0]).toEqual([210, 30]);
    for (const shape of ["rectangle", "circle", "triangle", "u"]) {
      let bed: Layout = { ...original, outline: preset(shape, 300, 150) };
      for (const [key, value] of [
        ["width_cm", 230],
        ["height_cm", 113],
        ["width_cm", 300],
        ["height_cm", 150],
      ] as const) {
        bed = resizeLayout(bed, key, value);
        for (const [x, y] of [...bed.outline, ...bed.holes.flat()]) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(bed.width_cm);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(bed.height_cm);
        }
      }
    }
  });

  it("represents concave U shapes, circles, triangles and cut-outs", () => {
    expect(
      usable([150, 150], { ...layout, outline: preset("u", 300, 200) }),
    ).toBe(false);
    expect(
      usable([30, 150], { ...layout, outline: preset("u", 300, 200) }),
    ).toBe(true);
    expect(
      usable([0, 0], { ...layout, outline: preset("circle", 300, 200) }),
    ).toBe(false);
    expect(
      usable([150, 100], { ...layout, outline: preset("triangle", 300, 200) }),
    ).toBe(true);
    expect(
      usable([150, 100], {
        ...layout,
        holes: [
          [
            [100, 50],
            [200, 50],
            [200, 150],
            [100, 150],
          ],
        ],
      }),
    ).toBe(false);
  });
  it("shows conflicts only for simultaneous occupancy, honoring exact dates", () => {
    const t = emptyTables();
    t.plants = [
      entity("a", { name: "A", family: "Fabaceae", neighbor_bad_ids: ["b"] }),
      entity("b", { name: "B", family: "Fabaceae" }),
    ];
    let entries = [
      entity("1", toData(planting())),
      entity("2", toData(planting("b", { x_cm: 40 }))),
    ];
    expect(warnings(layout, entries, t).map((w) => w.kind)).toEqual(
      expect.arrayContaining(["spacing", "overlap", "bad"]),
    );
    entries = [
      entries[0]!,
      entity(
        "2",
        toData(
          planting("b", {
            x_cm: 40,
            start_date: "2027-06-01",
            end_date: "2027-08-31",
          }),
        ),
      ),
    ];
    expect(warnings(layout, entries, t)).toEqual([]);
  });
  it("uses frozen explicit family, previous actual occupancy and a multi-year resting interval", () => {
    const t = emptyTables();
    t.plants = [
      entity("a", { name: "A", family: "Fabaceae" }),
      entity("old", { name: "Old", family: "Changed" }),
    ];
    const previous = entity(
      "1",
      toData(
        planting("old", {
          state: "completed",
          start_date: "2025-03-01",
          end_date: "2025-06-30",
        }),
      ),
    );
    const next = entity("2", toData(planting()));
    expect(
      warnings(layout, [previous, next], t).some((w) => w.kind === "rotation"),
    ).toBe(true);
    expect(
      warnings(
        layout,
        [
          {
            ...previous,
            data: toData(
              planting("a", {
                state: "planned",
                start_date: "2025-03-01",
                end_date: "2025-06-30",
              }),
            ),
          },
          next,
        ],
        t,
      ).some((w) => w.kind === "rotation"),
    ).toBe(false);
    expect(
      warnings({ ...layout, rotation_years: 1 }, [previous, next], t).some(
        (w) => w.kind === "rotation",
      ),
    ).toBe(false);
  });
  it("treats unknown families and seed weights as unknown instead of inventing conversions", () => {
    const t = emptyTables();
    t.plants = [entity("a", { name: "A" })];
    t.seed_lots = [entity("lot", { plant_id: "a", quantity: 10, unit: "g" })];
    const e = entity("1", toData(planting("a", { family_snapshot: "" })));
    expect(
      warnings(layout, [e], t).some((w) => w.kind === "unknownFamily"),
    ).toBe(true);
    expect(seedNeeds([e], t)[0]?.seeds).toBeNull();
    t.seed_lots.push(
      entity("count", { plant_id: "a", quantity: 0, unit: "seeds" }),
    );
    expect(seedNeeds([e], t)[0]?.buy).toBe(true);
  });
});

describe("individual bed positions and neighbor connections", () => {
  it("moves one plant independently and keeps the remaining grid and group identity", async () => {
    const { centers, moveIndividual, neighborSegments } =
      await import("../src/bed-geometry");
    const original = planting("a", { plant_count: 3, columns: 3 });
    const moved = moveIndividual(original, 1, [75, 90]);
    expect(centers(moved)).toEqual([
      [30, 30],
      [75, 90],
      [110, 30],
    ]);
    expect(centers(original)).toEqual([
      [30, 30],
      [70, 30],
      [110, 30],
    ]);
    expect(moved.plant_id).toBe(original.plant_id);
    expect(centers({ ...moved, x_cm: 40 })).toEqual([
      [40, 30],
      [85, 90],
      [120, 30],
    ]);
    const b = planting("b", { plant_count: 2, columns: 2, y_cm: 60 });
    expect(neighborSegments(original, b, 100)).toHaveLength(6);
    expect(
      neighborSegments(
        original,
        { ...b, start_date: "2028-01-01", end_date: "2028-02-01" },
        100,
      ),
    ).toEqual([]);
    expect(neighborSegments(original, b, 20)).toEqual([]);
  });
});
