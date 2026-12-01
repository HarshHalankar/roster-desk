/* Sample dataset: 36 employees, 6 pods, 20 brands (16 single-resource = 80%), 38 processes.
 * All names are fictional. Everything here is editable in the app (Setup tab). */
(function (root) {
  'use strict';

  const pods = [
    { id: 'pod1', name: 'Alpha Pod', leadId: 'e01' },
    { id: 'pod2', name: 'Bravo Pod', leadId: 'e02' },
    { id: 'pod3', name: 'Cedar Pod', leadId: 'e03' },
    { id: 'pod4', name: 'Delta Pod', leadId: 'e04' },
    { id: 'pod5', name: 'Echo Pod', leadId: 'e05' },
    { id: 'pod6', name: 'Falcon Pod', leadId: 'e06' },
  ];

  // [id, name, pod, prefOff (0=Sun), unavailDow]
  const emp = [
    ['e01', 'Meera Nair', 'pod1', [0], []], ['e02', 'Rohit Verma', 'pod2', [0], []], ['e03', 'Ananya Iyer', 'pod3', [0], []],
    ['e04', 'Kabir Malhotra', 'pod4', [0], []], ['e05', 'Sneha Kulkarni', 'pod5', [0], []], ['e06', 'Vikram Joshi', 'pod6', [0], []],
    ['a01', 'Aarav Mehta', 'pod1', [2], []], ['a02', 'Diya Sharma', 'pod1', [0], []], ['a03', 'Ishaan Gupta', 'pod1', [], []],
    ['a04', 'Kavya Reddy', 'pod2', [1], []], ['a05', 'Rahul Singh', 'pod2', [], []], ['a06', 'Pooja Patel', 'pod2', [0], []],
    ['a07', 'Arjun Rao', 'pod3', [3], []], ['a08', 'Neha Kapoor', 'pod3', [1], []],
    ['a09', 'Siddharth Jain', 'pod4', [], []], ['a10', 'Tanya Bhatia', 'pod4', [0], []], ['a11', 'Manish Yadav', 'pod4', [2], []],
    ['a12', 'Riya Das', 'pod5', [1], []], ['a13', 'Karan Chaudhary', 'pod5', [0], []], ['a14', 'Shreya Menon', 'pod5', [], []],
    ['a15', 'Aditya Bose', 'pod6', [3], []], ['a16', 'Nandini Pillai', 'pod6', [0], []], ['a17', 'Varun Sethi', 'pod1', [], []],
    ['a18', 'Ayesha Khan', 'pod2', [2], []], ['a19', 'Rohan Desai', 'pod3', [], []], ['a20', 'Ishita Banerjee', 'pod4', [1], []],
    ['a21', 'Harsh Vardhan', 'pod5', [], []], ['a22', 'Priya Krishnan', 'pod6', [0], []], ['a23', 'Dev Saxena', 'pod1', [], []],
    ['a24', 'Simran Kaur', 'pod2', [0], []], ['a25', 'Yash Agarwal', 'pod3', [4], []],
    ['f01', 'Lakshmi Narayan', 'pod4', [], []], ['f02', 'Omkar Patil', 'pod5', [], []], ['f03', 'Fatima Sheikh', 'pod6', [], []],
    ['f04', 'Tarun Mishra', 'pod1', [], []], ['f05', 'Bhavna Thakur', 'pod2', [], [0]],
  ];
  const employees = emp.map(([id, name, podId, prefOff, unavailDow]) => ({
    id, name, podId, prefOff, unavailDow, role: id.startsWith('e') ? 'Pod Lead' : id.startsWith('f') ? 'Floater' : 'Agent',
  }));

  const brandDefs = [];
  const processes = [];
  const assignments = [];
  let pn = 0, an = 0;
  function brand(id, name) { brandDefs.push({ id, name }); }
  function proc(brandId, name, calendar, shift, opts) {
    const id = 'p' + String(++pn).padStart(2, '0');
    processes.push(Object.assign({ id, brandId, name, calendar, shift, minCoverage: 1, dayMin: {}, dateMin: {} }, opts || {}));
    return id;
  }
  function assign(empId, processId, role) { assignments.push({ id: 'as' + String(++an).padStart(3, '0'), empId, processId, role: role || 'primary' }); }

  // ---- Multi-employee brands (4) ----
  brand('b01', 'Aurora Skincare');
  const aurCS = proc('b01', 'Customer Support', 'ALL365', 'GEN');
  const aurACC = proc('b01', 'Abandoned Cart', 'NO_SUN_PH', 'GEN');
  assign('a01', aurCS); assign('a02', aurCS); assign('a03', aurACC); assign('f04', aurCS, 'backup');

  brand('b02', 'Brewline Coffee');
  const brCS = proc('b02', 'Customer Support', 'ALL365', 'MOR');
  const brACC = proc('b02', 'Abandoned Cart', 'DAILY_NO_PH', 'MOR');
  const brNDR = proc('b02', 'NDR', 'NO_SUN_PH', 'MOR');
  assign('a04', brCS); assign('a05', brACC); assign('a06', brNDR);
  assign('a05', brCS, 'backup'); assign('a06', brCS, 'backup'); assign('a06', brACC, 'backup'); assign('f05', brCS, 'backup');

  brand('b03', 'Cobalt Footwear');
  const cobCS = proc('b03', 'Customer Support', 'DAILY_NO_PH', 'GEN', { minCoverage: 1, dayMin: { 5: 2, 6: 2 } });
  const cobNDR = proc('b03', 'NDR', 'NO_SUN_PH', 'GEN');
  assign('a07', cobCS); assign('a08', cobCS); assign('a08', cobNDR); assign('f05', cobCS, 'backup');

  brand('b04', 'Delta Home');
  const delCS = proc('b04', 'Customer Support', 'ALL365', 'GEN');
  const delRET = proc('b04', 'Retention', 'NO_SUN_PH', 'GEN');
  const delNDR = proc('b04', 'NDR', 'NO_SUN_PH', 'GEN');
  assign('a09', delCS); assign('a10', delRET); assign('a11', delNDR); assign('a10', delCS, 'backup'); assign('f01', delCS, 'backup');

  // ---- Single-resource brands (16): one dedicated owner handles every process of the brand ----
  const singles = [
    // id, name, owner, [[process, calendar, shift]...], backup floaters
    ['b05', 'Ember Candles', 'a12', [['Customer Support', 'ALL365', 'GEN'], ['Abandoned Cart', 'DAILY_NO_PH', 'GEN']], ['f01']],
    ['b06', 'Fablewear', 'a13', [['Customer Support', 'NO_SUN_PH', 'MOR'], ['Abandoned Cart', 'NO_SUN_PH', 'MOR']], []],
    ['b07', 'Gridly Gadgets', 'a14', [['Customer Support', 'DAILY_NO_PH', 'MOR'], ['NDR', 'NO_SUN_PH', 'MOR']], ['f02']],
    ['b08', 'Haven Linen', 'a15', [['Customer Support', 'NO_SUN_PH', 'GEN'], ['Retention', 'NO_SUN_PH', 'GEN']], []],
    ['b09', 'Indigo Pantry', 'a16', [['Customer Support', 'ALL365', 'GEN'], ['NDR', 'NO_SUN_PH', 'GEN']], ['f03']],
    ['b10', 'Juno Pet Care', 'a17', [['Customer Support', 'DAILY_NO_PH', 'GEN']], ['f04']],
    ['b11', 'Kiwi Kids', 'a18', [['Customer Support', 'NO_SUN_PH', 'GEN'], ['Abandoned Cart', 'NO_SUN_PH', 'GEN']], []],
    ['b12', 'Lumen Lighting', 'a19', [['Customer Support', 'NO_SUN_PH', 'GEN']], []],
    ['b13', 'Mosaic Jewels', 'a20', [['Customer Support', 'ALL365', 'GEN'], ['Abandoned Cart', 'DAILY_NO_PH', 'GEN']], ['f03']],
    ['b14', 'Nectar Wellness', 'a21', [['Customer Support', 'DAILY_NO_PH', 'GEN'], ['Retention', 'NO_SUN_PH', 'GEN']], ['f02']],
    ['b15', 'Orbit Audio', 'a22', [['Customer Support', 'NO_SUN_PH', 'GEN'], ['NDR', 'NO_SUN_PH', 'GEN']], []],
    ['b16', 'Petal & Pine', 'a23', [['Customer Support', 'NO_SUN_PH', 'GEN'], ['Abandoned Cart', 'NO_SUN_PH', 'GEN']], []],
    ['b17', 'Quill Stationers', 'a24', [['Customer Support', 'NO_SUN_PH', 'GEN']], []],
    ['b18', 'Ridge Outdoors', 'a25', [['Customer Support', 'ALL365', 'GEN']], ['f01', 'f03']],
    // second brand for two of the owners: different shift, so one person can hold both
    ['b19', 'Saffron Spice Co', 'a13', [['Customer Support', 'NO_SUN_PH', 'EVE']], []],
    ['b20', 'Tulsi Teas', 'a14', [['Customer Support', 'NO_SUN_PH', 'EVE']], []],
  ];
  singles.forEach(([bid, bname, owner, procs, backups]) => {
    brand(bid, bname);
    procs.forEach(([pname, cal, shift]) => {
      const pid = proc(bid, pname, cal, shift);
      assign(owner, pid);
      backups.forEach((f) => assign(f, pid, 'backup'));
    });
  });

  const holidays = [
    { date: '2026-12-25', name: 'Christmas Day' },
    { date: '2027-01-01', name: "New Year's Day" },
    { date: '2027-01-14', name: 'Makar Sankranti / Pongal' },
    { date: '2027-01-26', name: 'Republic Day' },
  ];

  const leaves = [
    { id: 'lv1', empId: 'a01', date: '2026-12-08', type: 'LEAVE', note: 'Personal' },
    { id: 'lv2', empId: 'a01', date: '2026-12-09', type: 'LEAVE', note: 'Personal' },
    { id: 'lv3', empId: 'a07', date: '2026-12-04', type: 'COMPOFF', note: 'Comp-off for Diwali shift' },
    { id: 'lv4', empId: 'a14', date: '2026-12-18', type: 'COMPOFF', note: 'Comp-off' },
    { id: 'lv5', empId: 'a20', date: '2026-12-21', type: 'LEAVE', note: 'Wedding' },
    { id: 'lv6', empId: 'a20', date: '2026-12-22', type: 'LEAVE', note: 'Wedding' },
    { id: 'lv7', empId: 'a09', date: '2026-12-14', type: 'LEAVE', note: 'Medical' },
    { id: 'lv8', empId: 'a19', date: '2026-12-30', type: 'LEAVE', note: 'Travel' },
  ];

  function makeSample() {
    return JSON.parse(JSON.stringify({
      settings: { maxConsecutive: 6, restExemption: 2 },
      pods, employees, brands: brandDefs, processes, assignments, holidays, leaves, covers: [], rosters: {},
    }));
  }
  const api = { makeSample };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SampleData = api;
})(typeof window !== 'undefined' ? window : globalThis);
