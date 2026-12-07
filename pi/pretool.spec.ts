import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PreToolText } from './pretool.ts'

const text = (t: string) => ({ type: 'text', text: t })
const call = { type: 'toolCall' }

test('hands over the text written before a tool call when the call begins', () => {
  const pre = new PreToolText()
  assert.deepEqual(pre.read({ type: 'start', partial: { content: [] } }), [])
  assert.deepEqual(pre.read({ type: 'text_delta', partial: { content: [text('Running the ')] } }), [])
  assert.deepEqual(pre.read({ type: 'toolcall_start', partial: { content: [text('Running the tests.'), call] } }), [
    'Running the tests.',
  ])
})

test('hands each text block over once', () => {
  const pre = new PreToolText()
  pre.read({ type: 'toolcall_start', partial: { content: [text('First.'), call] } })
  assert.deepEqual(pre.read({ type: 'toolcall_start', partial: { content: [text('First.'), call, text('Second.'), call] } }), [
    'Second.',
  ])
  assert.deepEqual(pre.end([text('First.'), call, text('Second.'), call]), [])
})

test('skips blank text', () => {
  const pre = new PreToolText()
  assert.deepEqual(pre.read({ type: 'toolcall_start', partial: { content: [text('\n  '), call] } }), [])
})

test('at the end, hands over text left in a message with tool calls', () => {
  const pre = new PreToolText()
  assert.deepEqual(pre.end([text('Checking.'), call]), ['Checking.'])
})

test('at the end, leaves a final reply with no tool call to the stop hook', () => {
  const pre = new PreToolText()
  assert.deepEqual(pre.end([text('All done.')]), [])
})

test('starts fresh for each message', () => {
  const pre = new PreToolText()
  pre.read({ type: 'toolcall_start', partial: { content: [text('First.'), call] } })
  pre.end([text('First.'), call])
  assert.deepEqual(pre.read({ type: 'toolcall_start', partial: { content: [text('Next.'), call] } }), ['Next.'])
})
