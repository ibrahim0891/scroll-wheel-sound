#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-2.0-or-later
"""Lightweight, dependency-free Linux evdev scroll & click reader for Wayland."""

import fcntl
import glob
import os
import select
import signal
import struct
import sys
import time

import utils.transport
import utils.session
# Linux input event constants
EV_SYN = 0x00
EV_KEY = 0x01
EV_REL = 0x02
EV_ABS = 0x03

SYN_REPORT = 0

REL_HWHEEL = 0x06
REL_WHEEL = 0x08
REL_WHEEL_HI_RES = 0x0B
REL_HWHEEL_HI_RES = 0x0C

ABS_MT_SLOT = 0x2F
ABS_MT_POSITION_X = 0x35
ABS_MT_POSITION_Y = 0x36
ABS_MT_TRACKING_ID = 0x39

BTN_LEFT = 0x110
BTN_RIGHT = 0x111
BTN_MIDDLE = 0x112
BTN_TOOL_DOUBLETAP = 0x14D
BTN_TOOL_TRIPLETAP = 0x14E

# struct input_event on 64-bit Linux (24 bytes)
EVENT_STRUCT = struct.Struct('llHHi')
EVENT_SIZE = EVENT_STRUCT.size

# EVIOCGABS(abs) = _IOR('E', 0x40 + abs, struct input_absinfo) (24 bytes = 6 ints)
def _eviocgabs(abs_code):
    return (2 << 30) | (24 << 16) | (ord('E') << 8) | (0x40 + abs_code)


def _parse_hex_bitmask(hex_str):
    """Parse kernel sysfs capability hex words (space-separated, MSB word first)."""
    words = [int(w, 16) for w in hex_str.strip().split() if w]
    mask = 0
    word_bits = 64 if sys.maxsize > 2**32 else 32
    for w in words:
        mask = (mask << word_bits) | w
    return mask


def _has_bit(mask, bit):
    return bool((mask >> bit) & 1)


def _sysfs_cap(event_name, cap_name):
    path = f'/sys/class/input/{event_name}/device/capabilities/{cap_name}'
    try:
        with open(path, 'r', encoding='utf-8') as f:
            return _parse_hex_bitmask(f.read())
    except OSError:
        return 0


def _read_abs_range(fd, abs_code, default_range=2000.0):
    try:
        buf = bytearray(24)
        fcntl.ioctl(fd, _eviocgabs(abs_code), buf)
        _val, minimum, maximum, _fuzz, _flat, _res = struct.unpack('6i', buf)
        span = float(maximum - minimum)
        return span if span > 10.0 else default_range
    except OSError:
        return default_range


class DeviceState:
    def __init__(self, path, fd, is_touchpad, is_wheel, has_buttons):
        self.path = path
        self.fd = fd
        self.is_touchpad = is_touchpad
        self.is_wheel = is_wheel
        self.has_buttons = has_buttons

        # Per-frame mouse wheel accumulators
        self.rel_wheel = 0
        self.rel_hwheel = 0
        self.rel_wheel_hi = 0
        self.rel_hwheel_hi = 0

        # Touchpad two-finger scroll state
        self.double_tap = False
        self.triple_tap = False
        self.slot = 0
        self.mt_x = None
        self.mt_y = None
        self.prev_mt_x = None
        self.prev_mt_y = None
        self.range_x = _read_abs_range(fd, ABS_MT_POSITION_X) if is_touchpad else 2000.0
        self.range_y = _read_abs_range(fd, ABS_MT_POSITION_Y) if is_touchpad else 2000.0

    def reset_touch_tracking(self):
        self.prev_mt_x = None
        self.prev_mt_y = None


def emit(line):
    sys.stdout.write(line + '\n')
    sys.stdout.flush()


class InputReader:
    def __init__(self):
        self.devices = {}  # fd -> DeviceState
        self.path_to_fd = {}
        self.epoll = select.epoll()
        self.last_status = None
        self.running = True

    def scan_devices(self):
        # Drop removed devices
        for path in list(self.path_to_fd.keys()):
            if not os.path.exists(path):
                self._remove_path(path)

        candidates = 0
        for path in sorted(glob.glob('/dev/input/event*')):
            ev_name = os.path.basename(path)
            rel = _sysfs_cap(ev_name, 'rel')
            abs_cap = _sysfs_cap(ev_name, 'abs')
            key = _sysfs_cap(ev_name, 'key')

            is_wheel = any(_has_bit(rel, b) for b in (REL_WHEEL, REL_HWHEEL, REL_WHEEL_HI_RES, REL_HWHEEL_HI_RES))
            is_touchpad = _has_bit(abs_cap, ABS_MT_POSITION_Y) and _has_bit(key, BTN_TOOL_DOUBLETAP)
            has_buttons = _has_bit(key, BTN_LEFT) and (_has_bit(rel, 0) or is_touchpad or is_wheel)

            if not (is_wheel or is_touchpad or has_buttons):
                continue

            candidates += 1
            if path in self.path_to_fd:
                continue

            if not os.access(path, os.R_OK):
                continue

            try:
                fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
            except OSError:
                continue

            state = DeviceState(path, fd, is_touchpad, is_wheel, has_buttons)
            self.devices[fd] = state
            self.path_to_fd[path] = fd
            self.epoll.register(fd, select.EPOLLIN)

        if self.devices:
            status = f'STATUS ok {len(self.devices)}'
        elif candidates > 0:
            status = f'STATUS permission_denied {candidates}'
        else:
            status = 'STATUS no_devices 0'

        if status != self.last_status:
            self.last_status = status
            emit(status)

    def _remove_fd(self, fd):
        state = self.devices.pop(fd, None)
        if state:
            self.path_to_fd.pop(state.path, None)
            try:
                self.epoll.unregister(fd)
            except OSError:
                pass
            try:
                os.close(fd)
            except OSError:
                pass

    def _remove_path(self, path):
        fd = self.path_to_fd.get(path)
        if fd is not None:
            self._remove_fd(fd)

    def _process_event(self, dev, ev_type, code, value):
        if ev_type == EV_REL and dev.is_wheel:
            if code == REL_WHEEL:
                dev.rel_wheel += value
            elif code == REL_HWHEEL:
                dev.rel_hwheel += value
            elif code == REL_WHEEL_HI_RES:
                dev.rel_wheel_hi += value
            elif code == REL_HWHEEL_HI_RES:
                dev.rel_hwheel_hi += value
            return

        if ev_type == EV_KEY:
            if dev.has_buttons and code in (BTN_LEFT, BTN_RIGHT, BTN_MIDDLE):
                if value == 1:
                    emit('CLICK press')
                elif value == 0:
                    emit('CLICK release')
            elif dev.is_touchpad:
                if code == BTN_TOOL_DOUBLETAP:
                    dev.double_tap = bool(value)
                    if not dev.double_tap:
                        dev.reset_touch_tracking()
                elif code == BTN_TOOL_TRIPLETAP:
                    dev.triple_tap = bool(value)
                    if dev.triple_tap:
                        dev.reset_touch_tracking()
            return

        if ev_type == EV_ABS and dev.is_touchpad:
            if code == ABS_MT_SLOT:
                dev.slot = value
            elif dev.slot == 0:
                if code == ABS_MT_TRACKING_ID and value < 0:
                    dev.mt_x = None
                    dev.mt_y = None
                    dev.reset_touch_tracking()
                elif code == ABS_MT_POSITION_X:
                    dev.mt_x = value
                elif code == ABS_MT_POSITION_Y:
                    dev.mt_y = value
            return

        if ev_type == EV_SYN and code == SYN_REPORT:
            # 1. Mouse wheel frame
            if dev.rel_wheel_hi or dev.rel_hwheel_hi:
                delta = (abs(dev.rel_wheel_hi) + abs(dev.rel_hwheel_hi)) / 120.0
                emit(f'SCROLL wheel {delta:.4f}')
            elif dev.rel_wheel or dev.rel_hwheel:
                delta = float(abs(dev.rel_wheel) + abs(dev.rel_hwheel))
                emit(f'SCROLL wheel {delta:.4f}')

            dev.rel_wheel = 0
            dev.rel_hwheel = 0
            dev.rel_wheel_hi = 0
            dev.rel_hwheel_hi = 0

            # 2. Touchpad two-finger frame
            if dev.is_touchpad and dev.double_tap and not dev.triple_tap:
                if dev.mt_x is not None and dev.mt_y is not None:
                    if dev.prev_mt_x is not None and dev.prev_mt_y is not None:
                        dy = abs(dev.mt_y - dev.prev_mt_y) / dev.range_y
                        dx = abs(dev.mt_x - dev.prev_mt_x) / dev.range_x
                        delta = (dy + dx) * 28.0
                        if delta >= 0.03:
                            emit(f'SCROLL touchpad {delta:.4f}')
                    dev.prev_mt_x = dev.mt_x
                    dev.prev_mt_y = dev.mt_y

    def run(self):
        self.scan_devices()
        last_scan = time.monotonic()
        try:
            last_dir_mtime = os.stat('/dev/input').st_mtime_ns
        except OSError:
            last_dir_mtime = 0

        while self.running:
            poll_timeout = 5.0 if self.devices else 2.0
            try:
                events = self.epoll.poll(timeout=poll_timeout)
            except InterruptedError:
                continue

            rescan_needed = False
            for fd, mask in events:
                if mask & (select.EPOLLERR | select.EPOLLHUP):
                    self._remove_fd(fd)
                    rescan_needed = True
                    continue

                dev = self.devices.get(fd)
                if not dev:
                    continue

                try:
                    data = os.read(fd, EVENT_SIZE * 64)
                except BlockingIOError:
                    continue
                except OSError:
                    self._remove_fd(fd)
                    rescan_needed = True
                    continue

                if not data:
                    self._remove_fd(fd)
                    rescan_needed = True
                    continue

                usable = len(data) - (len(data) % EVENT_SIZE)
                for offset in range(0, usable, EVENT_SIZE):
                    _sec, _usec, ev_type, code, value = EVENT_STRUCT.unpack_from(data, offset)
                    self._process_event(dev, ev_type, code, value)

            now = time.monotonic()
            scan_interval = 5.0 if self.devices else 2.0
            if rescan_needed or (now - last_scan >= scan_interval):
                last_scan = now
                try:
                    cur_mtime = os.stat('/dev/input').st_mtime_ns
                except OSError:
                    cur_mtime = 0
                if rescan_needed or not self.devices or cur_mtime != last_dir_mtime:
                    last_dir_mtime = cur_mtime
                    self.scan_devices()

    def close(self):
        self.running = False
        for fd in list(self.devices.keys()):
            self._remove_fd(fd)
        self.epoll.close()


def main():
    reader = InputReader()

    def _stop(_signum, _frame):
        reader.running = False

    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)

    try:
        reader.run()
    finally:
        reader.close()


if __name__ == '__main__':
    main()
