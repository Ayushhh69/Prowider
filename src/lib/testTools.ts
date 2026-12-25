// src/lib/testTools.ts
// The test tooling (bulk lead generation, the quota-reset button) writes to the
// database without any login, so it is off unless ENABLE_TEST_TOOLS=1 is set.

import { NextResponse } from 'next/server'

export function testToolsEnabled(): boolean {
  return process.env.ENABLE_TEST_TOOLS === '1'
}

/** The answer a test-only route gives when the tooling is off: a plain 404. */
export function testToolsDisabledResponse() {
  return NextResponse.json({ error: 'Not found' }, { status: 404 })
}
