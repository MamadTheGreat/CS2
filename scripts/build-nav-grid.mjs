#!/usr/bin/env node
/**
 * MatchMind CS2 — Nav-Grid Compiler (v7.1)
 *
 * Compiles compact RLE-encoded 256x256 (cell_px = 4 in 1024 radar space) walkable
 * navigation grids from:
 *   - /public/assets/radars/svg/<map>.svg (<clipPath id="paint-1">, transform="translate(...)",
 *     stroke="#87888a" & fill="#87888a" walls)
 *   - /public/assets/radars/hd/<map>.png / <map>_lower.png (alphaMin + optional pixelMaskFn)
 *
 * Usage:
 *   node scripts/build-nav-grid.mjs --map=de_nuke
 *   node scripts/build-nav-grid.mjs --map=de_mirage
 *   node scripts/build-nav-grid.mjs --map=all
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { MAP_RADAR_META, normalizeMapName } from '../demo-extractor/map_callouts.mjs';
import { clearNavGridCache, computeWalkablePath } from '../demo-extractor/tactical_nav.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const GRID_SIZE = 256;
const CELL_PX = 4; // 256 * 4 = 1024 radar px
const UNITS_PER_METER = 39.3701;

// Per-map calibrated solid obstacles, openings, multi-level portals & QA assertions
const MAP_NAV_PRESETS = {
  de_nuke: {
    svg: 'public/assets/radars/svg/de_nuke.svg',
    lowerPng: 'public/assets/radars/hd/de_nuke_lower.png',
    wallTolPx: 2.0,
    lowerAlphaMin: 150,
    // Tall impassable obstacles in upper deck radar coordinates
    upperCircles: [
      { id: 'silo_yard', x: 504.5, y: 650.5, r: 24 },
      { id: 'a_reactor_west', x: 584.5, y: 512.5, r: 8 },
      { id: 'a_reactor_east', x: 602.5, y: 512.5, r: 8 },
    ],
    portals: [
      {
        id: 'nuke_ramp_upper_lower',
        kind: 'ramp',
        from: { level: 'upper', x: 584, y: 412 },
        to: { level: 'lower', x: 584, y: 412 },
        bidirectional: true,
        cost_px: 4,
      },
      {
        id: 'nuke_secret_stairs',
        kind: 'stairs',
        from: { level: 'upper', x: 690, y: 740 },
        to: { level: 'lower', x: 708, y: 752 },
        bidirectional: true,
        cost_px: 14,
      },
      {
        id: 'nuke_vents_drop',
        kind: 'drop',
        from: { level: 'upper', x: 566, y: 582 },
        to: { level: 'lower', x: 572, y: 620 },
        bidirectional: false,
        cost_px: 44,
      },
      {
        id: 'nuke_heaven_drop_a',
        kind: 'drop',
        from: { level: 'upper', x: 646, y: 537, z_min: -320 },
        to: { level: 'upper', x: 624, y: 537 },
        bidirectional: false,
        cost_px: 24,
      },
      {
        id: 'nuke_hell_heaven_ladder',
        kind: 'ladder',
        from: { level: 'upper', x: 686, y: 536 },
        to: { level: 'upper', x: 686, y: 516 },
        bidirectional: true,
        cost_px: 22,
      },
    ],
    verifyCheckpoints: [
      { name: 'T Spawn', level: 'upper', x: 240, y: 560 },
      { name: 'Outside West', level: 'upper', x: 455, y: 645 },
      { name: 'Lobby', level: 'upper', x: 515, y: 595 },
      { name: 'Trophy', level: 'upper', x: 480, y: 495 },
      { name: 'Radio', level: 'upper', x: 515, y: 440 },
      { name: 'Ramp Upper', level: 'upper', x: 608, y: 432 },
      { name: 'Hut', level: 'upper', x: 548, y: 530 },
      { name: 'Squeaky', level: 'upper', x: 548, y: 595 },
      { name: 'A Site', level: 'upper', x: 588, y: 548 },
      { name: 'Mini', level: 'upper', x: 600, y: 600 },
      { name: 'Yard', level: 'upper', x: 618, y: 681 },
      { name: 'Garage', level: 'upper', x: 755, y: 675 },
      { name: 'Hell', level: 'upper', x: 660, y: 550 },
      { name: 'Heaven', level: 'upper', x: 660, y: 512, z: -150 },
      { name: 'CT Spawn', level: 'upper', x: 832, y: 462 },
      { name: 'Ramp Lower', level: 'lower', x: 608, y: 472 },
      { name: 'B Site', level: 'lower', x: 583, y: 537 },
      { name: 'Decon / Vents', level: 'lower', x: 572, y: 620 },
      { name: 'Control / Window', level: 'lower', x: 520, y: 602 },
      { name: 'Dark', level: 'lower', x: 664, y: 484 },
      { name: 'Secret', level: 'lower', x: 654, y: 614 },
    ],
  },
  de_mirage: {
    svg: 'public/assets/radars/svg/de_mirage.svg',
    wallTolPx: 2.0,
    expectedComponents: { shared: 1 },
    // Tall impassable obstacles in Mirage (Ticket Booth, A Site Triple/Default stacks, Mid stack, B Van)
    blockRects: {
      shared: [
        { id: 'ticket_booth', x1: 454, y1: 826, x2: 482, y2: 858 },
        { id: 'a_triple_box', x1: 505, y1: 749, x2: 531, y2: 775 },
        { id: 'a_default_stack', x1: 573, y1: 755, x2: 605, y2: 774 },
        { id: 'mid_boxes_stack', x1: 689, y1: 450, x2: 718, y2: 496 },
        { id: 'b_site_van', x1: 165, y1: 187, x2: 200, y2: 210 },
      ],
    },
    portals: [],
    verifyCheckpoints: [
      { name: 'T Spawn', level: 'shared', x: 890, y: 349 },
      { name: 'TV Room', level: 'shared', x: 762, y: 215 },
      { name: 'B Apartments', level: 'shared', x: 474, y: 215 },
      { name: 'B Site', level: 'shared', x: 222, y: 283 },
      { name: 'Market', level: 'shared', x: 272, y: 461 },
      { name: 'B Short', level: 'shared', x: 356, y: 312 },
      { name: 'Catwalk', level: 'shared', x: 438, y: 359 },
      { name: 'Underpass', level: 'shared', x: 474, y: 362 },
      { name: 'Ladder Room', level: 'shared', x: 392, y: 452 },
      { name: 'Window', level: 'shared', x: 435, y: 469 },
      { name: 'Mid', level: 'shared', x: 572, y: 453 },
      { name: 'Top Mid', level: 'shared', x: 740, y: 473 },
      { name: 'Connector', level: 'shared', x: 508, y: 547 },
      { name: 'Stairs', level: 'shared', x: 516, y: 626 },
      { name: 'Jungle', level: 'shared', x: 444, y: 643 },
      { name: 'CT Spawn', level: 'shared', x: 308, y: 687 },
      { name: 'Ticket Booth', level: 'shared', x: 416, y: 796 },
      { name: 'A Site', level: 'shared', x: 548, y: 740 },
      { name: 'A Ramp', level: 'shared', x: 698, y: 656 },
      { name: 'Back Alley', level: 'shared', x: 846, y: 622 },
      { name: 'Palace', level: 'shared', x: 692, y: 796 },
    ],
    verifyAssertions: [
      {
        name: 'B Apartments vs Catwalk solid wall detour',
        from: { level: 'shared', x: 455, y: 235 },
        to: { level: 'shared', x: 445, y: 355 },
        maxStraightM: 17.0,
        minPathM: 40.0,
      },
      {
        name: 'Connector vs A Ramp solid wall detour',
        from: { level: 'shared', x: 506, y: 546 },
        to: { level: 'shared', x: 650, y: 640 },
        minPathM: 24.0,
      },
      {
        name: 'Top Mid vs Palace building detour',
        from: { level: 'shared', x: 730, y: 475 },
        to: { level: 'shared', x: 710, y: 795 },
        minPathM: 45.0,
      },
      {
        name: 'Market Kitchen vs Ladder Room wall detour',
        from: { level: 'shared', x: 272, y: 461 },
        to: { level: 'shared', x: 392, y: 452 },
        maxStraightM: 16.0,
        minPathM: 25.0,
      },
      {
        name: 'CT Spawn vs Market open corridor',
        from: { level: 'shared', x: 308, y: 687 },
        to: { level: 'shared', x: 272, y: 461 },
        maxPathM: 34.0,
      },
      {
        name: 'Jungle <-> Stairs open support',
        from: { level: 'shared', x: 444, y: 643 },
        to: { level: 'shared', x: 516, y: 626 },
        maxPathM: 12.0,
      },
      {
        name: 'A Ramp <-> Tetris/A Site open support',
        from: { level: 'shared', x: 636, y: 684 },
        to: { level: 'shared', x: 572, y: 724 },
        maxPathM: 14.0,
      },
    ],
  },
  de_inferno: {
    svg: 'public/assets/radars/svg/de_inferno.svg',
    wallTolPx: 2.0,
    expectedComponents: { shared: 1 },
    blockCircles: {
      shared: [
        { id: 'b_fountain', x: 497, y: 225, r: 19 },
      ],
    },
    blockRects: {
      shared: [
        { id: 'alt_mid_wall_loop', x1: 396, y1: 740, x2: 416, y2: 752 },
        { id: 'b_oranges_stack', x1: 534, y1: 264, x2: 554, y2: 296 },
        { id: 'a_default_stack', x1: 847, y1: 731, x2: 865, y2: 748 },
        { id: 'a_site_moto_box', x1: 824, y1: 694, x2: 842, y2: 712 },
        // Second-story Apartments Balcony front ledge & east railing (one-way drop only)
        { id: 'balcony_a_site_ledge', x1: 868, y1: 780, x2: 922, y2: 788 },
        { id: 'balcony_pit_rail', x1: 918, y1: 780, x2: 924, y2: 868 },
        { id: 'balcony_west_wall', x1: 864, y1: 784, x2: 872, y2: 818 },
      ],
    },
    openRects: {
      shared: [
        // Pit ledge & Pit stairs drawn as stroke="#87888a" lines on de_inferno.svg
        { id: 'pit_ledge_drop_in', x1: 916, y1: 676, x2: 924, y2: 712 },
        { id: 'pit_stairs_open', x1: 916, y1: 716, x2: 942, y2: 742 },
        // Walkable floor under Balcony overhang connecting Pit to Mini-Pit
        { id: 'pit_to_minipit_overhang', x1: 938, y1: 784, x2: 958, y2: 794 },
      ],
    },
    portals: [
      {
        id: 'inferno_balcony_drop_pit',
        kind: 'drop',
        from: { level: 'shared', x: 912, y: 796 },
        to: { level: 'shared', x: 936, y: 768 },
        bidirectional: false,
        cost_px: 18,
      },
      {
        id: 'inferno_balcony_drop_a_site',
        kind: 'drop',
        from: { level: 'shared', x: 888, y: 796 },
        to: { level: 'shared', x: 888, y: 768 },
        bidirectional: false,
        cost_px: 18,
      },
    ],
    verifyCheckpoints: [
      { name: 'T Spawn', level: 'shared', x: 177, y: 706 },
      { name: 'T Ramp', level: 'shared', x: 320, y: 660 },
      { name: 'Alt Mid', level: 'shared', x: 460, y: 800 },
      { name: 'Second Mid', level: 'shared', x: 632, y: 816 },
      { name: 'Mid', level: 'shared', x: 569, y: 667 },
      { name: 'Bottom Banana', level: 'shared', x: 434, y: 494 },
      { name: 'Banana', level: 'shared', x: 492, y: 432 },
      { name: 'B Site', level: 'shared', x: 524, y: 231 },
      { name: 'Coffins', level: 'shared', x: 576, y: 129 },
      { name: 'Church', level: 'shared', x: 757, y: 216 },
      { name: 'CT Spawn', level: 'shared', x: 820, y: 412 },
      { name: 'Arch', level: 'shared', x: 704, y: 544 },
      { name: 'Library', level: 'shared', x: 831, y: 545 },
      { name: 'Short A', level: 'shared', x: 722, y: 633 },
      { name: 'Boiler', level: 'shared', x: 722, y: 722 },
      { name: 'Apartments', level: 'shared', x: 812, y: 845 },
      { name: 'Apartments Balcony', level: 'shared', x: 880, y: 796 },
      { name: 'A Site', level: 'shared', x: 852, y: 682 },
      { name: 'Pit', level: 'shared', x: 944, y: 735 },
      { name: 'Graveyard', level: 'shared', x: 946, y: 545 },
    ],
    verifyAssertions: [
      {
        name: 'Banana vs Arch solid building detour',
        from: { level: 'shared', x: 492, y: 432 },
        to: { level: 'shared', x: 704, y: 544 },
        maxStraightM: 32.0,
        minPathM: 60.0,
      },
      {
        name: 'Banana vs Mid solid building detour',
        from: { level: 'shared', x: 492, y: 432 },
        to: { level: 'shared', x: 569, y: 667 },
        maxStraightM: 32.0,
        minPathM: 40.0,
      },
      {
        name: 'T Ramp vs Bottom Banana building detour',
        from: { level: 'shared', x: 320, y: 660 },
        to: { level: 'shared', x: 434, y: 494 },
        minPathM: 20.0,
      },
      {
        name: 'Mid vs Apartments Hall solid wall detour (via Boiler)',
        from: { level: 'shared', x: 570, y: 700 },
        to: { level: 'shared', x: 760, y: 780 },
        minPathM: 28.0,
      },
      {
        name: 'Balcony -> Pit one-way drop (short)',
        from: { level: 'shared', x: 912, y: 796 },
        to: { level: 'shared', x: 944, y: 735 },
        maxPathM: 14.0,
      },
      {
        name: 'Pit -> Balcony forced Boiler rotation (long)',
        from: { level: 'shared', x: 944, y: 735 },
        to: { level: 'shared', x: 912, y: 796 },
        minPathM: 24.0,
      },
      {
        name: 'Balcony -> A Site one-way drop (short)',
        from: { level: 'shared', x: 888, y: 796 },
        to: { level: 'shared', x: 852, y: 682 },
        maxPathM: 18.0,
      },
      {
        name: 'A Site -> Balcony forced rotation (long)',
        from: { level: 'shared', x: 852, y: 682 },
        to: { level: 'shared', x: 888, y: 796 },
        minPathM: 20.0,
      },
      {
        name: 'Arch <-> Library/CT cross open support',
        from: { level: 'shared', x: 704, y: 544 },
        to: { level: 'shared', x: 831, y: 545 },
        maxPathM: 18.0,
      },
      {
        name: 'A Site <-> Porch open support',
        from: { level: 'shared', x: 812, y: 682 },
        to: { level: 'shared', x: 852, y: 682 },
        maxPathM: 10.0,
      },
    ],
  },
  de_dust2: {
    svg: 'public/assets/radars/svg/de_dust2.svg',
    wallTolPx: 1.8,
    expectedComponents: { shared: 1 },
    // Tall impassable obstacles in Dust II (Mid Xbox, A Long Blue Container, A Site Default, B Site Big Box, Long Car)
    blockRects: {
      shared: [
        { id: 'mid_xbox', x1: 482, y1: 400, x2: 504, y2: 422 },
        { id: 'long_a_blue_container', x1: 725, y1: 460, x2: 766, y2: 488 },
        { id: 'long_car', x1: 936, y1: 256, x2: 958, y2: 292 },
        { id: 'a_default_stack', x1: 788, y1: 168, x2: 804, y2: 184 },
        { id: 'b_site_stack', x1: 183, y1: 149, x2: 200, y2: 167 },
      ],
    },
    portals: [
      {
        id: 'dust2_short_a_drop_ct',
        kind: 'drop',
        from: { level: 'shared', x: 636, y: 248 },
        to: { level: 'shared', x: 604, y: 248 },
        bidirectional: false,
        cost_px: 20,
      },
      {
        id: 'dust2_xbox_jump_catwalk',
        kind: 'jump',
        from: { level: 'shared', x: 476, y: 412 },
        to: { level: 'shared', x: 524, y: 412 },
        bidirectional: true,
        cost_px: 64,
      },
      {
        // Underpass tunnel beneath the Short A overhang connecting CT Spawn to Elevator/A Ramp
        id: 'dust2_ct_underpass_elevator',
        kind: 'underpass',
        from: { level: 'shared', x: 604, y: 220 },
        to: { level: 'shared', x: 860, y: 220 },
        bidirectional: true,
        cost_px: 256,
      },
    ],
    verifyCheckpoints: [
      { name: 'T Spawn', level: 'shared', x: 434, y: 900 },
      { name: 'Outside Tunnels', level: 'shared', x: 190, y: 716 },
      { name: 'Upper Tunnels', level: 'shared', x: 174, y: 450 },
      { name: 'Lower Tunnels', level: 'shared', x: 376, y: 408 },
      { name: 'B Site', level: 'shared', x: 218, y: 150 },
      { name: 'B Doors', level: 'shared', x: 262, y: 234 },
      { name: 'CT Mid', level: 'shared', x: 463, y: 250 },
      { name: 'CT Spawn', level: 'shared', x: 600, y: 220 },
      { name: 'Mid Doors', level: 'shared', x: 468, y: 368 },
      { name: 'Mid', level: 'shared', x: 475, y: 550 },
      { name: 'Top Mid', level: 'shared', x: 612, y: 760 },
      { name: 'Outside Long', level: 'shared', x: 713, y: 709 },
      { name: 'Long Doors', level: 'shared', x: 708, y: 615 },
      { name: 'Pit', level: 'shared', x: 910, y: 645 },
      { name: 'Long A', level: 'shared', x: 872, y: 409 },
      { name: 'Elevator', level: 'shared', x: 860, y: 220 },
      { name: 'A Site', level: 'shared', x: 820, y: 150 },
      { name: 'Short A', level: 'shared', x: 650, y: 314 },
      { name: 'Catwalk', level: 'shared', x: 600, y: 415 },
      { name: 'Catwalk Xbox', level: 'shared', x: 524, y: 412 },
    ],
    verifyAssertions: [
      {
        name: 'Long A vs Short A/Catwalk solid building detour',
        from: { level: 'shared', x: 865, y: 370 },
        to: { level: 'shared', x: 650, y: 365 },
        maxStraightM: 25.0,
        minPathM: 45.0,
      },
      {
        name: 'Upper B Tunnels vs Mid solid wall detour',
        from: { level: 'shared', x: 220, y: 480 },
        to: { level: 'shared', x: 465, y: 480 },
        minPathM: 26.0,
      },
      {
        name: 'Outside Long vs Mid solid building detour',
        from: { level: 'shared', x: 708, y: 645 },
        to: { level: 'shared', x: 480, y: 620 },
        minPathM: 26.0,
      },
      {
        name: 'Short A -> CT Spawn one-way drop (short)',
        from: { level: 'shared', x: 645, y: 250 },
        to: { level: 'shared', x: 600, y: 220 },
        maxPathM: 14.0,
      },
      {
        name: 'CT Spawn -> Short A forced rotation (long)',
        from: { level: 'shared', x: 600, y: 220 },
        to: { level: 'shared', x: 645, y: 250 },
        minPathM: 24.0,
      },
      {
        name: 'Mid <-> CT Mid through Mid Doors slit',
        from: { level: 'shared', x: 460, y: 390 },
        to: { level: 'shared', x: 460, y: 290 },
        maxPathM: 14.0,
      },
      {
        name: 'B Site <-> Mid through B Doors slit',
        from: { level: 'shared', x: 215, y: 200 },
        to: { level: 'shared', x: 310, y: 220 },
        maxPathM: 16.0,
      },
      {
        name: 'Lower Tunnels <-> Mid open doorway',
        from: { level: 'shared', x: 410, y: 415 },
        to: { level: 'shared', x: 470, y: 415 },
        maxPathM: 10.0,
      },
      {
        name: 'Mid <-> Catwalk via Xbox jump',
        from: { level: 'shared', x: 476, y: 412 },
        to: { level: 'shared', x: 524, y: 412 },
        maxPathM: 10.0,
      },
      {
        name: 'Long Doors <-> Long A open doorway',
        from: { level: 'shared', x: 708, y: 585 },
        to: { level: 'shared', x: 780, y: 550 },
        maxPathM: 14.0,
      },
    ],
  },
  de_ancient: {
    svg: 'public/assets/radars/svg/de_ancient.svg',
    wallTolPx: 1.8,
    expectedComponents: { shared: 1 },
    blockRects: {
      shared: [
        // Central B Site stone pillar
        { id: 'b_site_pillar', x1: 739, y1: 407, x2: 764, y2: 430 },
        // A Site default box stack
        { id: 'a_default_stack', x1: 333, y1: 257, x2: 354, y2: 284 },
        // A Site west crate
        { id: 'a_west_crate', x1: 221, y1: 238, x2: 249, y2: 266 },
        // T Spawn stone/box cluster
        { id: 't_spawn_boxes', x1: 466, y1: 838, x2: 514, y2: 860 },
        // Mid/Elbow box stack
        { id: 'mid_elbow_box', x1: 512, y1: 574, x2: 536, y2: 592 },
      ],
    },
    portals: [],
    verifyCheckpoints: [
      { name: 'CT Spawn', level: 'shared', x: 516, y: 120 },
      { name: 'Temple', level: 'shared', x: 420, y: 156 },
      { name: 'A Site', level: 'shared', x: 300, y: 268 },
      { name: 'Donut', level: 'shared', x: 488, y: 272 },
      { name: 'Donut Mid', level: 'shared', x: 488, y: 380 },
      { name: 'House / Red Room', level: 'shared', x: 636, y: 260 },
      { name: 'CT Lane', level: 'shared', x: 760, y: 260 },
      { name: 'B Site', level: 'shared', x: 784, y: 412 },
      { name: 'B Site Back', level: 'shared', x: 728, y: 416 },
      { name: 'Cave / Jaguar', level: 'shared', x: 680, y: 400 },
      { name: 'Cave Entry', level: 'shared', x: 730, y: 480 },
      { name: 'B Ramp', level: 'shared', x: 832, y: 496 },
      { name: 'B Alley', level: 'shared', x: 796, y: 600 },
      { name: 'B Long', level: 'shared', x: 808, y: 680 },
      { name: 'T Spawn', level: 'shared', x: 492, y: 880 },
      { name: 'Mid', level: 'shared', x: 488, y: 480 },
      { name: 'Mid Lower', level: 'shared', x: 580, y: 588 },
      { name: 'Elbow', level: 'shared', x: 476, y: 520 },
      { name: 'A Main', level: 'shared', x: 312, y: 340 },
      { name: 'A Long', level: 'shared', x: 172, y: 440 },
      { name: 'Ruins', level: 'shared', x: 220, y: 600 },
      { name: 'Water', level: 'shared', x: 360, y: 720 },
    ],
    verifyAssertions: [
      {
        name: 'Temple vs A Site solid wall detour',
        from: { level: 'shared', x: 380, y: 156 },
        to: { level: 'shared', x: 360, y: 220 },
        maxStraightM: 10.0,
        minPathM: 24.0,
      },
      {
        name: 'Donut vs A Site solid wall detour',
        from: { level: 'shared', x: 488, y: 268 },
        to: { level: 'shared', x: 364, y: 268 },
        maxStraightM: 16.0,
        minPathM: 26.0,
      },
      {
        name: 'Mid vs Cave solid temple wall detour',
        from: { level: 'shared', x: 532, y: 480 },
        to: { level: 'shared', x: 668, y: 480 },
        minPathM: 32.0,
      },
      {
        name: 'A Main vs Donut solid wall detour',
        from: { level: 'shared', x: 312, y: 340 },
        to: { level: 'shared', x: 488, y: 340 },
        minPathM: 35.0,
      },
      {
        name: 'Donut vs Cave solid wall detour',
        from: { level: 'shared', x: 488, y: 380 },
        to: { level: 'shared', x: 680, y: 380 },
        minPathM: 45.0,
      },
      {
        name: 'Elbow vs Water solid wall detour',
        from: { level: 'shared', x: 476, y: 520 },
        to: { level: 'shared', x: 400, y: 740 },
        minPathM: 35.0,
      },
      {
        name: 'B Site central pillar detour',
        from: { level: 'shared', x: 728, y: 416 },
        to: { level: 'shared', x: 780, y: 416 },
        minPathM: 7.5,
        maxPathM: 10.0,
      },
      {
        name: 'Cave Entry <-> B Site open support',
        from: { level: 'shared', x: 730, y: 480 },
        to: { level: 'shared', x: 784, y: 412 },
        maxPathM: 14.0,
      },
      {
        name: 'A Main <-> A Site open support',
        from: { level: 'shared', x: 312, y: 340 },
        to: { level: 'shared', x: 300, y: 268 },
        maxPathM: 12.0,
      },
      {
        name: 'Mid <-> Elbow open support',
        from: { level: 'shared', x: 488, y: 480 },
        to: { level: 'shared', x: 476, y: 520 },
        maxPathM: 8.0,
      },
      {
        name: 'B Site <-> B Ramp open support',
        from: { level: 'shared', x: 784, y: 412 },
        to: { level: 'shared', x: 832, y: 496 },
        maxPathM: 16.0,
      },
    ],
  },
  de_anubis: {
    svg: 'public/assets/radars/svg/de_anubis.svg',
    wallTolPx: 1.8,
    expectedComponents: { shared: 1 },
    blockCircles: {
      shared: [
        // Central A Site stone fountain/pillar
        { x: 763.4, y: 272.9, r: 14.1 },
        // A Site east Heaven pillar
        { x: 848.3, y: 298.8, r: 9.4 },
        // B Site south column
        { x: 314.9, y: 568.2, r: 7.0 },
        // B/Canal entry column
        { x: 380.9, y: 505.8, r: 7.0 },
      ],
    },
    blockRects: {
      shared: [
        // Central B Site stone pillar
        { id: 'b_site_pillar', x1: 321, y1: 492, x2: 349, y2: 520 },
        // Mid/Connector solid stone block
        { id: 'mid_conn_box', x1: 532, y1: 556, x2: 556, y2: 581 },
        // Mid upper stone block
        { id: 'mid_upper_box', x1: 535, y1: 496, x2: 562, y2: 516 },
        // A Main/Walkway diamond crate
        { id: 'a_main_diamond', x1: 716, y1: 341, x2: 730, y2: 355 },
        // Connector box
        { id: 'connector_box', x1: 633, y1: 608, x2: 649, y2: 618 },
      ],
    },
    portals: [],
    verifyCheckpoints: [
      { name: 'CT Spawn', level: 'shared', x: 496, y: 160 },
      { name: 'CT East', level: 'shared', x: 600, y: 120 },
      { name: 'A Site', level: 'shared', x: 784, y: 256 },
      { name: 'Heaven', level: 'shared', x: 691, y: 366 },
      { name: 'Walkway', level: 'shared', x: 840, y: 400 },
      { name: 'Boat', level: 'shared', x: 746, y: 538 },
      { name: 'A Main', level: 'shared', x: 727, y: 695 },
      { name: 'A Main Mid', level: 'shared', x: 710, y: 560 },
      { name: 'Alley', level: 'shared', x: 648, y: 860 },
      { name: 'Palace', level: 'shared', x: 544, y: 340 },
      { name: 'Mid', level: 'shared', x: 530, y: 565 },
      { name: 'Mid N', level: 'shared', x: 496, y: 432 },
      { name: 'Mid Door', level: 'shared', x: 583, y: 563 },
      { name: 'Connector', level: 'shared', x: 616, y: 615 },
      { name: 'Canal', level: 'shared', x: 476, y: 617 },
      { name: 'Bridge', level: 'shared', x: 508, y: 704 },
      { name: 'Dark', level: 'shared', x: 416, y: 412 },
      { name: 'Temple', level: 'shared', x: 320, y: 394 },
      { name: 'B Site', level: 'shared', x: 313, y: 513 },
      { name: 'Back B', level: 'shared', x: 188, y: 548 },
      { name: 'B Main', level: 'shared', x: 305, y: 640 },
      { name: 'Ruins', level: 'shared', x: 354, y: 818 },
      { name: 'T Spawn', level: 'shared', x: 516, y: 936 },
    ],
    verifyAssertions: [
      {
        name: 'A Main/Boat vs Mid solid east divider detour',
        from: { level: 'shared', x: 710, y: 480 },
        to: { level: 'shared', x: 580, y: 480 },
        maxStraightM: 18.0,
        minPathM: 35.0,
      },
      {
        name: 'A Main vs Mid solid wall detour',
        from: { level: 'shared', x: 710, y: 520 },
        to: { level: 'shared', x: 580, y: 520 },
        minPathM: 28.0,
      },
      {
        name: 'B Main vs Canal solid wall detour',
        from: { level: 'shared', x: 305, y: 640 },
        to: { level: 'shared', x: 425, y: 625 },
        maxStraightM: 18.0,
        minPathM: 36.0,
      },
      {
        name: 'Temple vs Mid solid wall detour',
        from: { level: 'shared', x: 320, y: 394 },
        to: { level: 'shared', x: 496, y: 432 },
        minPathM: 28.0,
      },
      {
        name: 'Heaven vs CT Spawn solid wall detour',
        from: { level: 'shared', x: 691, y: 366 },
        to: { level: 'shared', x: 496, y: 220 },
        minPathM: 36.0,
      },
      {
        name: 'Mid vs Mid North solid wall detour',
        from: { level: 'shared', x: 530, y: 540 },
        to: { level: 'shared', x: 496, y: 432 },
        maxStraightM: 16.0,
        minPathM: 38.0,
      },
      {
        name: 'A Site central pillar detour',
        from: { level: 'shared', x: 736, y: 273 },
        to: { level: 'shared', x: 792, y: 273 },
        minPathM: 8.5,
        maxPathM: 11.0,
      },
      {
        name: 'B Site central pillar detour',
        from: { level: 'shared', x: 300, y: 506 },
        to: { level: 'shared', x: 368, y: 506 },
        minPathM: 10.0,
        maxPathM: 13.0,
      },
      {
        name: 'Mid Door slit open passage',
        from: { level: 'shared', x: 583, y: 536 },
        to: { level: 'shared', x: 583, y: 592 },
        maxPathM: 9.0,
      },
      {
        name: 'Canal <-> Connector open support',
        from: { level: 'shared', x: 485, y: 618 },
        to: { level: 'shared', x: 595, y: 615 },
        maxPathM: 16.0,
      },
      {
        name: 'B Site <-> Back B open support',
        from: { level: 'shared', x: 270, y: 548 },
        to: { level: 'shared', x: 188, y: 548 },
        maxPathM: 15.0,
      },
      {
        name: 'Bridge <-> Canal open stair path',
        from: { level: 'shared', x: 508, y: 704 },
        to: { level: 'shared', x: 476, y: 617 },
        maxPathM: 16.0,
      },
    ],
  },
  de_overpass: {
    mainPng: 'public/assets/radars/hd/de_overpass.png',
    mainAlphaMin: 180,
    expectedComponents: { shared: 1 },
    blockRects: {
      shared: [
        // Seal Heaven front cliff/railing overhang so A* cannot walk across mid-air to B Site / Graffiti
        { id: 'heaven_front_railing', x1: 592, y1: 244, x2: 724, y2: 256 },
        // A Site white truck / dice cover box (keeps anchor 506,206 and A Site 491,206 walkable)
        { id: 'a_site_dice_truck', x1: 506, y1: 210, x2: 526, y2: 228 },
      ],
    },
    portals: [
      {
        id: 'overpass_heaven_drop',
        kind: 'drop',
        from: { level: 'shared', x: 620, y: 235, z_min: 200 },
        to: { level: 'shared', x: 670, y: 320 },
        bidirectional: false,
        cost_px: 20,
      },
    ],
    verifyCheckpoints: [
      { name: 'A Site', level: 'shared', x: 491, y: 206 },
      { name: 'B Site', level: 'shared', x: 721, y: 349 },
      { name: 'B Site Drop', level: 'shared', x: 670, y: 320 },
      { name: 'Heaven', level: 'shared', x: 620, y: 235 },
      { name: 'ABC', level: 'shared', x: 780, y: 290 },
      { name: 'Graffiti', level: 'shared', x: 614, y: 364 },
      { name: 'Bathrooms', level: 'shared', x: 427, y: 370 },
      { name: 'Bank', level: 'shared', x: 458, y: 88 },
      { name: 'CT Spawn', level: 'shared', x: 577, y: 93 },
      { name: 'Connector', level: 'shared', x: 510, y: 462 },
      { name: 'Connector Upper', level: 'shared', x: 465, y: 410 },
      { name: 'Short', level: 'shared', x: 645, y: 455 },
      { name: 'Construction', level: 'shared', x: 843, y: 319 },
      { name: 'Monster', level: 'shared', x: 804, y: 558 },
      { name: 'Monster Tunnel', level: 'shared', x: 839, y: 535 },
      { name: 'Water', level: 'shared', x: 646, y: 529 },
      { name: 'Fountain', level: 'shared', x: 489, y: 664 },
      { name: 'Party', level: 'shared', x: 346, y: 516 },
      { name: 'Playground', level: 'shared', x: 335, y: 746 },
      { name: 'Long A', level: 'shared', x: 290, y: 348 },
      { name: 'Park', level: 'shared', x: 220, y: 698 },
      { name: 'T Tunnels', level: 'shared', x: 760, y: 740 },
      { name: 'T Spawn', level: 'shared', x: 656, y: 954 },
    ],
    verifyAssertions: [
      {
        name: 'Long A <-> Bathrooms solid wall detour',
        from: { level: 'shared', x: 290, y: 348 },
        to: { level: 'shared', x: 427, y: 370 },
        maxStraightM: 20.0,
        minPathM: 40.0,
      },
      {
        name: 'Water <-> Connector Upper wall detour',
        from: { level: 'shared', x: 646, y: 529 },
        to: { level: 'shared', x: 465, y: 410 },
        minPathM: 28.0,
      },
      {
        name: 'Monster <-> B Site solid wall detour',
        from: { level: 'shared', x: 804, y: 558 },
        to: { level: 'shared', x: 721, y: 349 },
        minPathM: 32.0,
      },
      {
        name: 'Monster <-> ABC/CT solid wall detour',
        from: { level: 'shared', x: 804, y: 558 },
        to: { level: 'shared', x: 780, y: 290 },
        minPathM: 32.0,
      },
      {
        name: 'Heaven (z=320) -> B Site one-way drop',
        from: { level: 'shared', x: 620, y: 235, z: 320 },
        to: { level: 'shared', x: 670, y: 320, z: 70 },
        maxPathM: 8.0,
      },
      {
        name: 'B Site (z=70) -> Heaven forced CT rotation',
        from: { level: 'shared', x: 670, y: 320, z: 70 },
        to: { level: 'shared', x: 620, y: 235, z: 320 },
        minPathM: 32.0,
      },
      {
        name: 'CT Spawn <-> Heaven open walk',
        from: { level: 'shared', x: 577, y: 93 },
        to: { level: 'shared', x: 620, y: 235 },
        maxPathM: 30.0,
      },
      {
        name: 'Graffiti <-> B Site open support',
        from: { level: 'shared', x: 614, y: 364 },
        to: { level: 'shared', x: 721, y: 349 },
        maxPathM: 18.0,
      },
      {
        name: 'Short <-> Water open support',
        from: { level: 'shared', x: 645, y: 455 },
        to: { level: 'shared', x: 646, y: 529 },
        maxPathM: 12.0,
      },
      {
        name: 'A Site <-> CT Spawn open path',
        from: { level: 'shared', x: 491, y: 206 },
        to: { level: 'shared', x: 577, y: 93 },
        maxPathM: 22.0,
      },
    ],
  },
  de_train: {
    mainPng: 'public/assets/radars/hd/de_train.png',
    mainAlphaMin: 245,
    lowerPng: 'public/assets/radars/hd/de_train_lower.png',
    lowerAlphaMin: 245,
    pruneMaxCells: 24,
    expectedComponents: { upper: 1, lower: 1 },
    blockPolys: {
      upper: [
        // A Site tilted Red / Hell train car
        [[481, 446], [587, 420], [595, 444], [489, 472]],
      ],
      lower: [
        [[481, 446], [587, 420], [595, 444], [489, 472]],
      ],
    },
    blockRects: {
      upper: [
        { id: 'a_yellow_train', x1: 646, y1: 384, x2: 750, y2: 408 },
        { id: 'a_default_train', x1: 600, y1: 521, x2: 724, y2: 553 },
        { id: 'b_blue_train', x1: 499, y1: 749, x2: 595, y2: 779 },
        { id: 'b_red_train', x1: 649, y1: 735, x2: 765, y2: 779 },
        { id: 'b_yellow_train', x1: 495, y1: 807, x2: 619, y2: 847 },
        { id: 'b_orange_train', x1: 572, y1: 877, x2: 684, y2: 903 },
      ],
      lower: [
        { id: 'a_yellow_train', x1: 646, y1: 384, x2: 750, y2: 408 },
        { id: 'a_default_train', x1: 600, y1: 521, x2: 724, y2: 553 },
        { id: 'b_blue_train', x1: 499, y1: 749, x2: 595, y2: 779 },
        { id: 'b_red_train', x1: 649, y1: 735, x2: 765, y2: 779 },
        { id: 'b_yellow_train', x1: 495, y1: 807, x2: 619, y2: 847 },
        { id: 'b_orange_train', x1: 572, y1: 877, x2: 684, y2: 903 },
      ],
    },
    portals: [
      {
        id: 'train_popdog_drop',
        kind: 'drop',
        from: { level: 'upper', x: 380, y: 560 },
        to: { level: 'lower', x: 390, y: 590 },
        bidirectional: false,
        cost_px: 20,
      },
      {
        id: 'train_popdog_ladder',
        kind: 'ladder',
        from: { level: 'lower', x: 390, y: 590 },
        to: { level: 'upper', x: 380, y: 560 },
        bidirectional: false,
        cost_px: 64,
      },
      {
        id: 'train_b_upper_lower_ramp',
        kind: 'ramp',
        from: { level: 'upper', x: 320, y: 620 },
        to: { level: 'lower', x: 320, y: 680 },
        bidirectional: true,
        cost_px: 48,
      },
      {
        id: 'train_brown_halls_stairs',
        kind: 'stairs',
        from: { level: 'upper', x: 340, y: 440 },
        to: { level: 'lower', x: 370, y: 440 },
        bidirectional: true,
        cost_px: 40,
      },
    ],
    verifyCheckpoints: [
      { name: 'T Spawn', level: 'upper', x: 140, y: 170 },
      { name: 'T Alley', level: 'upper', x: 520, y: 130 },
      { name: 'T Main', level: 'upper', x: 780, y: 130 },
      { name: 'Showers Upper', level: 'upper', x: 330, y: 240 },
      { name: 'Ivy North', level: 'upper', x: 820, y: 260 },
      { name: 'Ivy', level: 'upper', x: 830, y: 410 },
      { name: 'Electric East', level: 'upper', x: 930, y: 450 },
      { name: 'Electric South', level: 'upper', x: 860, y: 560 },
      { name: 'A Site North', level: 'upper', x: 570, y: 380 },
      { name: 'A Site Center', level: 'upper', x: 610, y: 470 },
      { name: 'A Site East', level: 'upper', x: 700, y: 460 },
      { name: 'A Site SE', level: 'upper', x: 700, y: 565 },
      { name: 'Connector', level: 'upper', x: 630, y: 610 },
      { name: 'Connector South', level: 'upper', x: 690, y: 670 },
      { name: 'Popdog Upper', level: 'upper', x: 380, y: 560 },
      { name: 'Brown Halls Upper', level: 'upper', x: 340, y: 440 },
      { name: 'B Upper', level: 'upper', x: 320, y: 620 },
      { name: 'B Ramp', level: 'upper', x: 370, y: 725 },
      { name: 'B Site West', level: 'upper', x: 470, y: 810 },
      { name: 'B Site North', level: 'upper', x: 620, y: 750 },
      { name: 'B Site East', level: 'upper', x: 720, y: 840 },
      { name: 'Back B', level: 'upper', x: 790, y: 860 },
      { name: 'CT B', level: 'upper', x: 880, y: 820 },
      { name: 'CT Spawn', level: 'upper', x: 960, y: 740 },
      { name: 'B Lower', level: 'lower', x: 320, y: 760 },
      { name: 'B Lower W', level: 'lower', x: 320, y: 680 },
      { name: 'Brown Halls Lower', level: 'lower', x: 370, y: 440 },
      { name: 'Popdog Lower', level: 'lower', x: 390, y: 590 },
      { name: 'B Site Lower', level: 'lower', x: 620, y: 815 },
    ],
    verifyAssertions: [
      {
        name: 'Popdog Upper -> Popdog Lower drop',
        from: { level: 'upper', x: 380, y: 560, z: 40 },
        to: { level: 'lower', x: 390, y: 590, z: -140 },
        maxPathM: 4.5,
      },
      {
        name: 'Popdog Lower -> Popdog Upper ladder (slower than drop)',
        from: { level: 'lower', x: 390, y: 590, z: -140 },
        to: { level: 'upper', x: 380, y: 560, z: 40 },
        minPathM: 5.5,
        maxPathM: 12.0,
      },
      {
        name: 'A Main/Brown Halls (upper) <-> T Alley roof isolation detour',
        from: { level: 'upper', x: 412, y: 410, z: 40 },
        to: { level: 'upper', x: 520, y: 130, z: 40 },
        minPathM: 40.0,
      },
      {
        name: 'B Site Yellow train solid detour',
        from: { level: 'upper', x: 555, y: 792, z: 40 },
        to: { level: 'upper', x: 555, y: 862, z: 40 },
        minPathM: 14.0,
      },
      {
        name: 'A Site Default train solid detour',
        from: { level: 'upper', x: 662, y: 506, z: 40 },
        to: { level: 'upper', x: 662, y: 566, z: 40 },
        minPathM: 12.0,
      },
      {
        name: 'B Upper (upper) <-> B Lower (lower) ramp crossing',
        from: { level: 'upper', x: 320, y: 620, z: 40 },
        to: { level: 'lower', x: 320, y: 680, z: -140 },
        maxPathM: 10.0,
      },
      {
        name: 'Ivy <-> Electric East open support',
        from: { level: 'upper', x: 830, y: 410, z: 40 },
        to: { level: 'upper', x: 930, y: 450, z: 40 },
        maxPathM: 18.0,
      },
      {
        name: 'Back B <-> B Site East open support',
        from: { level: 'upper', x: 790, y: 860, z: 40 },
        to: { level: 'upper', x: 720, y: 840, z: 40 },
        maxPathM: 12.0,
      },
    ],
  },
  de_vertigo: {
    mainPng: 'public/assets/radars/hd/de_vertigo.png',
    mainAlphaMin: 220,
    // Exclude lower-deck dark purple peek-through and pure black shaft voids on the 51st floor (upper)
    mainPixelMaskFn: (r, g, b, a) => a >= 220 && !(r < 85 && g < 60 && b >= g) && !(r < 25 && g < 25 && b < 25),
    lowerPng: 'public/assets/radars/hd/de_vertigo_lower.png',
    lowerAlphaMin: 220,
    // Dark purple IS Valve's floor palette for the 50th floor (lower); exclude only pitch-black elevator shaft void
    lowerPixelMaskFn: (r, g, b, a) => a >= 220 && !(r < 28 && g < 25 && b < 32),
    pruneMaxCells: 4,
    expectedComponents: { upper: 1, lower: 1 },
    blockRects: {
      upper: [
        // Prevent upper deck from picking up lower-floor T Spawn drawing & scaffolding rim
        { id: 'upper_t_spawn_void', x1: 150, y1: 635, x2: 492, y2: 868 },
        // Seal central elevator car shaft void
        { id: 'upper_elevator_shaft', x1: 458, y1: 598, x2: 492, y2: 648 },
      ],
      lower: [
        // Seal pitch-black elevator shaft hole on the 50th floor
        { id: 'lower_elevator_shaft', x1: 478, y1: 484, x2: 516, y2: 562 },
      ],
    },
    portals: [
      {
        id: 'vertigo_a_ramp',
        kind: 'ramp',
        from: { level: 'upper', x: 600, y: 700 },
        to: { level: 'lower', x: 565, y: 660 },
        bidirectional: true,
        cost_px: 120,
      },
      {
        id: 'vertigo_b_stairs',
        kind: 'stairs',
        from: { level: 'upper', x: 200, y: 360 },
        to: { level: 'lower', x: 190, y: 450 },
        bidirectional: true,
        cost_px: 64,
      },
      {
        id: 'vertigo_mid_t_stairs',
        kind: 'stairs',
        from: { level: 'upper', x: 300, y: 560 },
        to: { level: 'lower', x: 265, y: 680 },
        bidirectional: true,
        cost_px: 56,
      },
    ],
    verifyCheckpoints: [
      // Upper level (51st floor, z >= 11700)
      { name: 'A Site', level: 'upper', x: 720, y: 598 },
      { name: 'A Site N', level: 'upper', x: 730, y: 480 },
      { name: 'A Site E', level: 'upper', x: 770, y: 550 },
      { name: 'Crane', level: 'upper', x: 730, y: 740 },
      { name: 'A Ramp Top', level: 'upper', x: 600, y: 700 },
      { name: 'Headshot', level: 'upper', x: 690, y: 410 },
      { name: 'Elevator', level: 'upper', x: 575, y: 390 },
      { name: 'Elevator S', level: 'upper', x: 575, y: 480 },
      { name: 'CT Spawn', level: 'upper', x: 550, y: 240 },
      { name: 'Mid', level: 'upper', x: 420, y: 380 },
      { name: 'Mid S', level: 'upper', x: 400, y: 520 },
      { name: 'Mid W', level: 'upper', x: 340, y: 460 },
      { name: 'B Site', level: 'upper', x: 227, y: 243 },
      { name: 'B Site E', level: 'upper', x: 330, y: 240 },
      { name: 'B Site S', level: 'upper', x: 220, y: 320 },
      { name: 'B Stairs Top', level: 'upper', x: 200, y: 360 },
      { name: 'B Lobby N', level: 'upper', x: 300, y: 560 },
      // Lower level (50th floor, z < 11700)
      { name: 'T Spawn', level: 'lower', x: 410, y: 740 },
      { name: 'T Spawn W', level: 'lower', x: 330, y: 740 },
      { name: 'T Stairs Bot', level: 'lower', x: 265, y: 680 },
      { name: 'B Main', level: 'lower', x: 240, y: 560 },
      { name: 'B Stairs Bot', level: 'lower', x: 190, y: 450 },
      { name: 'Lower Mid W', level: 'lower', x: 310, y: 450 },
      { name: 'Lower Mid C', level: 'lower', x: 430, y: 490 },
      { name: 'Lower Mid E', level: 'lower', x: 570, y: 490 },
      { name: 'A Ramp Bot', level: 'lower', x: 565, y: 660 },
    ],
    verifyAssertions: [
      {
        name: 'A Site (upper) <-> Lower A Ramp (lower) ramp crossing',
        from: { level: 'upper', x: 720, y: 598, z: 11800 },
        to: { level: 'lower', x: 565, y: 660, z: 11480 },
        minPathM: 22.0,
      },
      {
        name: 'B Site (upper) <-> B Stairs Bot (lower) stairs crossing',
        from: { level: 'upper', x: 227, y: 243, z: 11800 },
        to: { level: 'lower', x: 190, y: 450, z: 11480 },
        minPathM: 16.0,
        maxPathM: 32.0,
      },
      {
        name: 'B Site (upper) <-> Mid (upper) solid divider detour',
        from: { level: 'upper', x: 227, y: 243, z: 11800 },
        to: { level: 'upper', x: 420, y: 380, z: 11800 },
        minPathM: 28.0,
      },
      {
        name: 'A Site W (upper) <-> Mid S (upper) abyss gap detour',
        from: { level: 'upper', x: 540, y: 520, z: 11800 },
        to: { level: 'upper', x: 420, y: 520, z: 11800 },
        maxStraightM: 14.0,
        minPathM: 34.0,
      },
      {
        name: 'A Site (upper) <-> Elevator (upper) solid wall detour',
        from: { level: 'upper', x: 720, y: 598, z: 11800 },
        to: { level: 'upper', x: 575, y: 390, z: 11800 },
        minPathM: 28.0,
      },
      {
        name: 'Lower Mid C (lower) <-> B Main (lower) wall/shaft detour',
        from: { level: 'lower', x: 430, y: 490, z: 11480 },
        to: { level: 'lower', x: 240, y: 560, z: 11480 },
        minPathM: 22.0,
      },
      {
        name: 'B Site <-> B Site East open support',
        from: { level: 'upper', x: 227, y: 243, z: 11800 },
        to: { level: 'upper', x: 330, y: 240, z: 11800 },
        maxPathM: 12.0,
      },
      {
        name: 'A Site <-> A Site North open support',
        from: { level: 'upper', x: 720, y: 598, z: 11800 },
        to: { level: 'upper', x: 730, y: 480, z: 11800 },
        maxPathM: 16.0,
      },
    ],
  },
};

function sampleArc(x0, y0, rx, ry, xAxisRotDeg, largeArc, sweep, x1, y1) {
  const rad = (xAxisRotDeg * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);
  const dx2 = (x0 - x1) / 2;
  const dy2 = (y0 - y1) / 2;
  const x1p = cosR * dx2 + sinR * dy2;
  const y1p = -sinR * dx2 + cosR * dy2;
  let arx = Math.abs(rx);
  let ary = Math.abs(ry);
  if (arx === 0 || ary === 0) return [[x1, y1]];
  const lambda = (x1p * x1p) / (arx * arx) + (y1p * y1p) / (ary * ary);
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    arx *= s;
    ary *= s;
  }
  const sign = largeArc === sweep ? -1 : 1;
  const num = Math.max(0, arx * arx * ary * ary - arx * arx * y1p * y1p - ary * ary * x1p * x1p);
  const den = arx * arx * y1p * y1p + ary * ary * x1p * x1p;
  const factor = den > 0 ? sign * Math.sqrt(num / den) : 0;
  const cxp = factor * ((arx * y1p) / ary);
  const cyp = factor * (-(ary * x1p) / arx);
  const cx = cosR * cxp - sinR * cyp + (x0 + x1) / 2;
  const cy = sinR * cxp + cosR * cyp + (y0 + y1) / 2;
  const vecAngle = (ux, uy, vx, vy) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    let ang = len > 0 ? Math.acos(Math.max(-1, Math.min(1, dot / len))) : 0;
    if (ux * vy - uy * vx < 0) ang = -ang;
    return ang;
  };
  const theta1 = vecAngle(1, 0, (x1p - cxp) / arx, (y1p - cyp) / ary);
  let dTheta = vecAngle((x1p - cxp) / arx, (y1p - cyp) / ary, (-x1p - cxp) / arx, (-y1p - cyp) / ary);
  if (!sweep && dTheta > 0) dTheta -= 2 * Math.PI;
  if (sweep && dTheta < 0) dTheta += 2 * Math.PI;
  const steps = Math.max(8, Math.ceil(Math.abs(dTheta) / (Math.PI / 16)));
  const pts = [];
  for (let i = 1; i <= steps; i++) {
    const t = theta1 + (dTheta * i) / steps;
    const xr = arx * Math.cos(t);
    const yr = ary * Math.sin(t);
    pts.push([cosR * xr - sinR * yr + cx, sinR * xr + cosR * yr + cy]);
  }
  return pts;
}

function parseTranslateAttr(tag) {
  const m = String(tag || '').match(/transform="[^"]*translate\(\s*([-.\d]+)(?:[\s,]+([-.\d]+))?\s*\)/i);
  if (!m) return [0, 0];
  return [Number.parseFloat(m[1]) || 0, Number.parseFloat(m[2] ?? '0') || 0];
}

function parseSvgSubpaths(d, offsetX = 0, offsetY = 0) {
  const tokens = String(d || '').match(/[A-Za-z]|-?\d*\.?\d+(?:e[+-]?\d+)?/gi) || [];
  const subpaths = [];
  let cur = [];
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let cmd = '';
  let i = 0;
  const num = () => Number.parseFloat(tokens[i++]);
  const pushPt = (x, y) => cur.push([x + offsetX, y + offsetY]);
  while (i < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[i])) cmd = tokens[i++];
    switch (cmd) {
      case 'M': {
        if (cur.length) subpaths.push(cur);
        cx = num();
        cy = num();
        sx = cx;
        sy = cy;
        cur = [[cx + offsetX, cy + offsetY]];
        cmd = 'L';
        break;
      }
      case 'm': {
        if (cur.length) subpaths.push(cur);
        cx += num();
        cy += num();
        sx = cx;
        sy = cy;
        cur = [[cx + offsetX, cy + offsetY]];
        cmd = 'l';
        break;
      }
      case 'L': {
        cx = num();
        cy = num();
        pushPt(cx, cy);
        break;
      }
      case 'l': {
        cx += num();
        cy += num();
        pushPt(cx, cy);
        break;
      }
      case 'H': {
        cx = num();
        pushPt(cx, cy);
        break;
      }
      case 'h': {
        cx += num();
        pushPt(cx, cy);
        break;
      }
      case 'V': {
        cy = num();
        pushPt(cx, cy);
        break;
      }
      case 'v': {
        cy += num();
        pushPt(cx, cy);
        break;
      }
      case 'A': {
        const rx = num();
        const ry = num();
        const rot = num();
        const la = num();
        const sw = num();
        const nx = num();
        const ny = num();
        for (const p of sampleArc(cx, cy, rx, ry, rot, la, sw, nx, ny)) pushPt(p[0], p[1]);
        cx = nx;
        cy = ny;
        break;
      }
      case 'C': {
        const x1 = num();
        const y1 = num();
        const x2 = num();
        const y2 = num();
        const x3 = num();
        const y3 = num();
        for (let s = 1; s <= 8; s++) {
          const t = s / 8;
          const mt = 1 - t;
          pushPt(
            mt * mt * mt * cx + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3,
            mt * mt * mt * cy + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3,
          );
        }
        cx = x3;
        cy = y3;
        break;
      }
      case 'Q': {
        const x1 = num();
        const y1 = num();
        const x2 = num();
        const y2 = num();
        for (let s = 1; s <= 6; s++) {
          const t = s / 6;
          const mt = 1 - t;
          pushPt(mt * mt * cx + 2 * mt * t * x1 + t * t * x2, mt * mt * cy + 2 * mt * t * y1 + t * t * y2);
        }
        cx = x2;
        cy = y2;
        break;
      }
      case 'Z':
      case 'z': {
        if (cur.length) pushPt(sx, sy);
        cx = sx;
        cy = sy;
        break;
      }
      default: {
        i += 1;
        break;
      }
    }
  }
  if (cur.length) subpaths.push(cur);
  return subpaths;
}

function collectSvgPathElements(svg) {
  const results = [];
  const stack = [[0, 0]];
  const tagRe = /<(\/?)(g|path)\b([^>]*)>/gi;
  let m;
  while ((m = tagRe.exec(svg)) !== null) {
    const isClose = m[1] === '/';
    const tagName = m[2].toLowerCase();
    const attrs = m[3] || '';
    const selfClosing = attrs.trimEnd().endsWith('/');
    if (tagName === 'g') {
      if (isClose) {
        if (stack.length > 1) stack.pop();
      } else if (!selfClosing) {
        const [tx, ty] = parseTranslateAttr(attrs);
        const [px, py] = stack[stack.length - 1];
        stack.push([px + tx, py + ty]);
      }
    } else if (tagName === 'path' && !isClose) {
      const dMatch = attrs.match(/\bd="([^"]+)"/i);
      if (!dMatch) continue;
      const [px, py] = stack[stack.length - 1];
      const [tx, ty] = parseTranslateAttr(attrs);
      results.push({ attrs, d: dMatch[1], dx: px + tx, dy: py + ty });
    }
  }
  return results;
}

function pointInPolyEvenOdd(x, y, polys) {
  let inside = false;
  for (const poly of polys) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0];
      const yi = poly[i][1];
      const xj = poly[j][0];
      const yj = poly[j][1];
      if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)) {
        inside = !inside;
      }
    }
  }
  return inside;
}

function distToSegSq(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return (px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2;
}

function decodePngRgba(filePath) {
  const buf = fs.readFileSync(filePath);
  let pos = 8;
  let width = 0;
  let height = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = 4;
  const stride = width * bpp + 1;
  const px = Buffer.alloc(width * height * bpp);
  for (let y = 0; y < height; y++) {
    const f = raw[y * stride];
    const rowIn = y * stride + 1;
    const rowOut = y * width * bpp;
    for (let x = 0; x < width * bpp; x++) {
      const a = x >= bpp ? px[rowOut + x - bpp] : 0;
      const b = y > 0 ? px[rowOut - width * bpp + x] : 0;
      const c = (x >= bpp && y > 0) ? px[rowOut - width * bpp + x - bpp] : 0;
      let val = raw[rowIn + x];
      if (f === 1) val = (val + a) & 0xff;
      else if (f === 2) val = (val + b) & 0xff;
      else if (f === 3) val = (val + ((a + b) >> 1)) & 0xff;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        val = (val + (pa <= pb && pa <= pc ? a : (pb <= pc ? b : c))) & 0xff;
      }
      px[rowOut + x] = val;
    }
  }
  return { width, height, px };
}

function rasterizeSvgGrid(svgPath, { wallTolPx = 2.0, blockCircles = [] } = {}) {
  const svg = fs.readFileSync(svgPath, 'utf8');
  const clipBlockMatch = svg.match(/<clipPath[^>]*id="paint-1"[^>]*>([\s\S]*?)<\/clipPath>/i);
  if (!clipBlockMatch) {
    throw new Error(`Missing <clipPath id="paint-1"> in ${svgPath}`);
  }
  const clipPaths = [...clipBlockMatch[1].matchAll(/<path[^>]*>/gi)].map((m) => m[0]);
  if (!clipPaths.length) {
    throw new Error(`Empty <clipPath id="paint-1"> in ${svgPath}`);
  }
  const clipPolys = clipPaths.flatMap((tag) => {
    const d = tag.match(/\bd="([^"]+)"/i)?.[1] || '';
    const [dx, dy] = parseTranslateAttr(tag);
    return parseSvgSubpaths(d, dx, dy);
  });

  const allPaths = collectSvgPathElements(svg);
  const wallStrokePolys = allPaths
    .filter((p) => /stroke="#87888a"/i.test(p.attrs))
    .flatMap((p) => parseSvgSubpaths(p.d, p.dx, p.dy));
  const wallFillPolys = allPaths
    .filter((p) => /fill="#87888a"/i.test(p.attrs))
    .flatMap((p) => parseSvgSubpaths(p.d, p.dx, p.dy));
  const wallTolSq = wallTolPx * wallTolPx;

  const grid = new Uint8Array(GRID_SIZE * GRID_SIZE);
  for (let gy = 0; gy < GRID_SIZE; gy++) {
    const ry = gy * CELL_PX + CELL_PX / 2;
    for (let gx = 0; gx < GRID_SIZE; gx++) {
      const rx = gx * CELL_PX + CELL_PX / 2;
      if (!pointInPolyEvenOdd(rx, ry, clipPolys)) continue;

      let blocked = false;
      for (const poly of wallStrokePolys) {
        for (let i = 1; i < poly.length; i++) {
          if (distToSegSq(rx, ry, poly[i - 1][0], poly[i - 1][1], poly[i][0], poly[i][1]) <= wallTolSq) {
            blocked = true;
            break;
          }
        }
        if (blocked) break;
      }
      if (!blocked && wallFillPolys.length > 0 && pointInPolyEvenOdd(rx, ry, wallFillPolys)) {
        blocked = true;
      }
      if (!blocked && blockCircles.length > 0) {
        for (const c of blockCircles) {
          const d2 = (rx - c.x) ** 2 + (ry - c.y) ** 2;
          if (d2 <= c.r * c.r) {
            blocked = true;
            break;
          }
        }
      }
      if (!blocked) {
        grid[gy * GRID_SIZE + gx] = 1;
      }
    }
  }
  return grid;
}

function rasterizePngGrid(pngPath, { alphaMin = 150, pixelMaskFn = null } = {}) {
  const png = decodePngRgba(pngPath);
  const scaleX = png.width / 1024;
  const scaleY = png.height / 1024;
  const grid = new Uint8Array(GRID_SIZE * GRID_SIZE);
  for (let gy = 0; gy < GRID_SIZE; gy++) {
    const py = Math.min(png.height - 1, Math.floor((gy * CELL_PX + CELL_PX / 2) * scaleY));
    for (let gx = 0; gx < GRID_SIZE; gx++) {
      const px = Math.min(png.width - 1, Math.floor((gx * CELL_PX + CELL_PX / 2) * scaleX));
      const idx = (py * png.width + px) * 4;
      const r = png.px[idx];
      const g = png.px[idx + 1];
      const b = png.px[idx + 2];
      const a = png.px[idx + 3];
      if (a < alphaMin) continue;
      if (pixelMaskFn && !pixelMaskFn(r, g, b, a)) continue;
      grid[gy * GRID_SIZE + gx] = 1;
    }
  }
  return grid;
}

function applyLayerOverrides(grid, { blockCircles = [], blockRects = [], blockPolys = [], openRects = [] } = {}) {
  if (!blockCircles.length && !blockRects.length && !blockPolys.length && !openRects.length) return;
  for (let gy = 0; gy < GRID_SIZE; gy++) {
    const ry = gy * CELL_PX + CELL_PX / 2;
    for (let gx = 0; gx < GRID_SIZE; gx++) {
      const rx = gx * CELL_PX + CELL_PX / 2;
      let blocked = false;
      for (const c of blockCircles) {
        if ((rx - c.x) ** 2 + (ry - c.y) ** 2 <= c.r * c.r) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        for (const r of blockRects) {
          if (rx >= r.x1 && rx <= r.x2 && ry >= r.y1 && ry <= r.y2) {
            blocked = true;
            break;
          }
        }
      }
      if (!blocked && blockPolys.length > 0 && pointInPolyEvenOdd(rx, ry, blockPolys)) {
        blocked = true;
      }
      if (blocked) grid[gy * GRID_SIZE + gx] = 0;

      for (const r of openRects) {
        if (rx >= r.x1 && rx <= r.x2 && ry >= r.y1 && ry <= r.y2) {
          grid[gy * GRID_SIZE + gx] = 1;
          break;
        }
      }
    }
  }
}

function countConnectedComponents4(grid) {
  const seen = new Uint8Array(grid.length);
  const sizes = [];
  for (let i = 0; i < grid.length; i++) {
    if (!grid[i] || seen[i]) continue;
    const q = [i];
    seen[i] = 1;
    let head = 0;
    while (head < q.length) {
      const u = q[head++];
      const ux = u % GRID_SIZE;
      const uy = (u / GRID_SIZE) | 0;
      if (ux + 1 < GRID_SIZE && grid[u + 1] && !seen[u + 1]) { seen[u + 1] = 1; q.push(u + 1); }
      if (ux - 1 >= 0 && grid[u - 1] && !seen[u - 1]) { seen[u - 1] = 1; q.push(u - 1); }
      if (uy + 1 < GRID_SIZE && grid[u + GRID_SIZE] && !seen[u + GRID_SIZE]) { seen[u + GRID_SIZE] = 1; q.push(u + GRID_SIZE); }
      if (uy - 1 >= 0 && grid[u - GRID_SIZE] && !seen[u - GRID_SIZE]) { seen[u - GRID_SIZE] = 1; q.push(u - GRID_SIZE); }
    }
    sizes.push(q.length);
  }
  return sizes.sort((a, b) => b - a);
}

function pruneSmallComponents(grid, maxPruneSize) {
  if (!maxPruneSize || maxPruneSize <= 0) return 0;
  const seen = new Uint8Array(grid.length);
  let removed = 0;
  for (let i = 0; i < grid.length; i++) {
    if (!grid[i] || seen[i]) continue;
    const q = [i];
    seen[i] = 1;
    let head = 0;
    while (head < q.length) {
      const u = q[head++];
      const ux = u % GRID_SIZE;
      const uy = (u / GRID_SIZE) | 0;
      if (ux + 1 < GRID_SIZE && grid[u + 1] && !seen[u + 1]) { seen[u + 1] = 1; q.push(u + 1); }
      if (ux - 1 >= 0 && grid[u - 1] && !seen[u - 1]) { seen[u - 1] = 1; q.push(u - 1); }
      if (uy + 1 < GRID_SIZE && grid[u + GRID_SIZE] && !seen[u + GRID_SIZE]) { seen[u + GRID_SIZE] = 1; q.push(u + GRID_SIZE); }
      if (uy - 1 >= 0 && grid[u - GRID_SIZE] && !seen[u - GRID_SIZE]) { seen[u - GRID_SIZE] = 1; q.push(u - GRID_SIZE); }
    }
    if (q.length <= maxPruneSize) {
      for (const idx of q) grid[idx] = 0;
      removed += q.length;
    }
  }
  return removed;
}

function encodeBitGridRle(grid) {
  if (!grid.length) return 'rle1:0:';
  const startVal = grid[0] ? 1 : 0;
  const runs = [];
  let cur = startVal;
  let count = 0;
  for (let i = 0; i < grid.length; i++) {
    const v = grid[i] ? 1 : 0;
    if (v === cur) {
      count += 1;
    } else {
      runs.push(count);
      cur = v;
      count = 1;
    }
  }
  if (count > 0) runs.push(count);
  return `rle1:${startVal}:${runs.join(',')}`;
}

function countWalkable(grid) {
  let c = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i]) c += 1;
  return c;
}

function isWalkableAtRadar(grid, rx, ry) {
  const gx = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(rx / CELL_PX)));
  const gy = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(ry / CELL_PX)));
  return grid[gy * GRID_SIZE + gx] === 1;
}

function buildMapNavGrid(mapName) {
  const norm = normalizeMapName(mapName);
  if (!norm || !MAP_NAV_PRESETS[norm]) {
    throw new Error(`No nav preset configured for "${mapName}". Configured: ${Object.keys(MAP_NAV_PRESETS).join(', ')}`);
  }
  const preset = MAP_NAV_PRESETS[norm];
  const meta = MAP_RADAR_META[norm];
  if (!meta) throw new Error(`Missing radar meta for ${norm}`);

  const layers = {};
  const primaryLevel = meta.z_threshold !== null ? 'upper' : 'shared';
  if (preset.svg) {
    const primaryGrid = rasterizeSvgGrid(path.join(ROOT, preset.svg), {
      wallTolPx: preset.wallTolPx ?? 2.0,
      blockCircles: preset.upperCircles || [],
    });
    layers[primaryLevel] = primaryGrid;
  } else if (preset.mainPng) {
    layers[primaryLevel] = rasterizePngGrid(path.join(ROOT, preset.mainPng), {
      alphaMin: preset.mainAlphaMin ?? 150,
      pixelMaskFn: preset.mainPixelMaskFn || null,
    });
  }
  if (preset.lowerPng) {
    layers.lower = rasterizePngGrid(path.join(ROOT, preset.lowerPng), {
      alphaMin: preset.lowerAlphaMin ?? 150,
      pixelMaskFn: preset.lowerPixelMaskFn || null,
    });
  }

  for (const [lvl, g] of Object.entries(layers)) {
    applyLayerOverrides(g, {
      blockCircles: preset.blockCircles?.[lvl] || [],
      blockRects: preset.blockRects?.[lvl] || [],
      blockPolys: preset.blockPolys?.[lvl] || [],
      openRects: preset.openRects?.[lvl] || [],
    });
    if (preset.pruneMaxCells) {
      pruneSmallComponents(g, preset.pruneMaxCells);
    }
  }

  for (const portal of (preset.portals || [])) {
    const fromLayer = layers[portal.from.level];
    const toLayer = layers[portal.to.level];
    if (!fromLayer || !toLayer) {
      throw new Error(`Portal ${portal.id} references missing layer (${portal.from.level} -> ${portal.to.level})`);
    }
    if (!isWalkableAtRadar(fromLayer, portal.from.x, portal.from.y)) {
      throw new Error(`Portal ${portal.id} source (${portal.from.level} [${portal.from.x},${portal.from.y}]) is NOT walkable!`);
    }
    if (!isWalkableAtRadar(toLayer, portal.to.x, portal.to.y)) {
      throw new Error(`Portal ${portal.id} target (${portal.to.level} [${portal.to.x},${portal.to.y}]) is NOT walkable!`);
    }
  }

  for (const cp of (preset.verifyCheckpoints || [])) {
    const layer = layers[cp.level];
    if (!layer || !isWalkableAtRadar(layer, cp.x, cp.y)) {
      throw new Error(`Checkpoint "${cp.name}" (${cp.level} [${cp.x},${cp.y}]) is NOT walkable!`);
    }
  }

  const cellUnits = CELL_PX * meta.scale;
  const cellM = Math.round((cellUnits / UNITS_PER_METER) * 1000) / 1000;
  const encodedLayers = {};
  const stats = {};
  for (const [k, g] of Object.entries(layers)) {
    const comps = countConnectedComponents4(g);
    const expected = preset.expectedComponents?.[k];
    if (expected !== undefined && comps.length !== expected) {
      throw new Error(`${norm}[${k}] expected ${expected} connected component(s), found ${comps.length} [${comps.slice(0, 6).join(', ')}]`);
    }
    encodedLayers[k] = encodeBitGridRle(g);
    stats[k] = {
      walkable_cells: countWalkable(g),
      total_cells: GRID_SIZE * GRID_SIZE,
      components_4conn: comps.length,
    };
  }

  return {
    schema_version: '1.0.0',
    map_name: norm,
    is_multi_level: meta.z_threshold !== null,
    grid_size: GRID_SIZE,
    cell_px: CELL_PX,
    radar_scale: meta.scale,
    cell_u: Math.round(cellUnits * 100) / 100,
    cell_m: cellM,
    layers: encodedLayers,
    portals: preset.portals || [],
    layer_stats: stats,
    generated_at: new Date().toISOString().slice(0, 10),
  };
}

function runMapVerifyAssertions(mapName) {
  const norm = normalizeMapName(mapName);
  const preset = MAP_NAV_PRESETS[norm];
  const checks = preset?.verifyAssertions || [];
  if (!checks.length) return;
  clearNavGridCache();
  for (const a of checks) {
    const res = computeWalkablePath(
      norm,
      { radar_x: a.from.x, radar_y: a.from.y, z: a.from.z, level: a.from.level },
      { radar_x: a.to.x, radar_y: a.to.y, z: a.to.z, level: a.to.level },
    );
    if (!res.available || !res.reachable) {
      throw new Error(`Assertion "${a.name}" failed on ${norm}: reachable=${res.reachable}, reason=${res.reason}`);
    }
    if (a.maxStraightM !== undefined && res.straight_m > a.maxStraightM) {
      throw new Error(`Assertion "${a.name}" straight_m=${res.straight_m} > ${a.maxStraightM}`);
    }
    if (a.minPathM !== undefined && res.path_m < a.minPathM) {
      throw new Error(`Assertion "${a.name}" path_m=${res.path_m} < ${a.minPathM}`);
    }
    if (a.maxPathM !== undefined && res.path_m > a.maxPathM) {
      throw new Error(`Assertion "${a.name}" path_m=${res.path_m} > ${a.maxPathM}`);
    }
    console.log(`  [ASSERT OK] ${a.name}: straight=${res.straight_m}m, path=${res.path_m}m`);
  }
}

const mapArg = process.argv.find((a) => a.startsWith('--map='))?.slice(6) || 'de_nuke';
const targets = mapArg === 'all' ? Object.keys(MAP_NAV_PRESETS) : [mapArg];
const outDir = path.join(ROOT, 'demo-extractor', 'data', 'nav_grids');
fs.mkdirSync(outDir, { recursive: true });

for (const t of targets) {
  const doc = buildMapNavGrid(t);
  const outPath = path.join(outDir, `${doc.map_name}.json`);
  fs.writeFileSync(outPath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  const bytes = Buffer.byteLength(JSON.stringify(doc), 'utf8');
  console.log(`Built ${path.relative(ROOT, outPath)} (${bytes} B):`, JSON.stringify(doc.layer_stats));
  runMapVerifyAssertions(t);
}
