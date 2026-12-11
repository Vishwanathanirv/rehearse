/**
 * The scratchpad's coding tasks. Each has a hidden edge-case suite and a way to build an input of
 * any size, so the same solution can be run at 100, 1,000, 10,000 and 50,000 items.
 */
export type Task = {
  id: string;
  title: string;
  /** The function the candidate has to define. */
  fn: string;
  prompt: string;
  starter: string;
  /** The same task in Python: the function to define and its starting text. */
  fnPy: string;
  starterPy: string;
  tests: { name: string; args: unknown[]; ok: (out: unknown, args: unknown[]) => boolean }[];
  /** An input of size n built to be the slow case for a careless solution. */
  scale: (n: number) => unknown[];
  /** The growth class of a good answer, which the page shows next to what was measured. */
  target: "n" | "nlog";
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export const TASKS: Task[] = [
  {
    id: "first-duplicate",
    title: "First duplicate",
    fn: "firstDuplicate",
    prompt: "Return the first value that has already appeared earlier in the array, reading left to right. Return -1 when every value is different.",
    starter: "function firstDuplicate(nums) {\n  \n}\n",
    fnPy: "first_duplicate",
    starterPy: "def first_duplicate(nums):\n    pass\n",
    tests: [
      { name: "empty array", args: [[]], ok: (o) => o === -1 },
      { name: "all different", args: [[3, 1, 4, 5]], ok: (o) => o === -1 },
      { name: "repeat at the end", args: [[2, 7, 1, 8, 2]], ok: (o) => o === 2 },
      { name: "two repeats, the earlier second copy wins", args: [[1, 2, 3, 2, 1]], ok: (o) => o === 2 },
      { name: "negative and zero values", args: [[-1, 0, -1, 0]], ok: (o) => o === -1 },
      { name: "a single value", args: [[7]], ok: (o) => o === -1 },
      { name: "the same value throughout", args: [[5, 5, 5, 5]], ok: (o) => o === 5 },
    ],
    scale: (n) => [Array.from({ length: n }, (_, i) => (i === n - 1 ? 0 : i + 1))],
    target: "n",
  },
  {
    id: "two-sum",
    title: "Two that add up",
    fn: "twoSum",
    prompt: "Return the indices [i, j] with i < j of two numbers that add up to the target, or null when no pair does. Any valid pair is accepted.",
    starter: "function twoSum(nums, target) {\n  \n}\n",
    fnPy: "two_sum",
    starterPy: "def two_sum(nums, target):\n    pass\n",
    tests: [
      { name: "a pair in the middle", args: [[2, 7, 11, 15], 9], ok: (o, [a, t]) => valid(a as number[], t as number, o) },
      { name: "no pair", args: [[1, 2, 3], 100], ok: (o) => o === null },
      { name: "empty array", args: [[], 5], ok: (o) => o === null },
      { name: "a single number cannot pair with itself", args: [[4], 8], ok: (o) => o === null },
      { name: "two equal numbers", args: [[3, 3], 6], ok: (o, [a, t]) => valid(a as number[], t as number, o) },
      { name: "negative numbers", args: [[-3, 4, 3, 90], 0], ok: (o, [a, t]) => valid(a as number[], t as number, o) },
    ],
    scale: (n) => [Array.from({ length: n }, (_, i) => i * 2), 2 * (n - 1) + 2 * (n - 2)],
    target: "n",
  },
  {
    id: "merge-intervals",
    title: "Merge intervals",
    fn: "mergeIntervals",
    prompt: "Given [start, end] pairs in any order, return them merged: overlapping or touching pairs become one, sorted by start. Do not change the input.",
    starter: "function mergeIntervals(intervals) {\n  \n}\n",
    fnPy: "merge_intervals",
    starterPy: "def merge_intervals(intervals):\n    pass\n",
    tests: [
      { name: "empty", args: [[]], ok: (o) => same(o, []) },
      { name: "no overlap", args: [[[1, 2], [4, 5]]], ok: (o) => same(o, [[1, 2], [4, 5]]) },
      { name: "overlap", args: [[[1, 3], [2, 6], [8, 10]]], ok: (o) => same(o, [[1, 6], [8, 10]]) },
      { name: "touching counts as overlap", args: [[[1, 4], [4, 5]]], ok: (o) => same(o, [[1, 5]]) },
      { name: "unsorted input", args: [[[8, 10], [1, 3], [2, 6]]], ok: (o) => same(o, [[1, 6], [8, 10]]) },
      { name: "one pair inside another", args: [[[1, 10], [2, 3]]], ok: (o) => same(o, [[1, 10]]) },
      { name: "the input is left alone", args: [[[5, 6], [1, 2]]], ok: (o, a) => same(o, [[1, 2], [5, 6]]) && same((a as number[][])[0], [[5, 6], [1, 2]]) },
    ],
    scale: (n) => [Array.from({ length: n }, (_, i) => [(n - i) * 3, (n - i) * 3 + 1])],
    target: "nlog",
  },
];

function valid(nums: number[], target: number, out: unknown): boolean {
  if (!Array.isArray(out) || out.length !== 2) return false;
  const [i, j] = out as number[];
  return Number.isInteger(i) && Number.isInteger(j) && i >= 0 && j > i && j < nums.length && nums[i] + nums[j] === target;
}

export const taskById = (id: string) => TASKS.find((t) => t.id === id) ?? null;
