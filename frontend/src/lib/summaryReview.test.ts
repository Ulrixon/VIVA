import { expect,it,vi } from 'vitest'
import { summaryApi } from './summaryReview'
const draft = {submissionId:'21',locked:false,decision:null,savedComment:'Existing',draft:{id:'7',text:'Draft'}}
it('sends the exact accepted text and verifies the stored comment and edit decision',async()=>{
  const post200=vi.fn().mockResolvedValue({submission_id:'21',locked:false,decision:'Accepted with edits',saved_comment:' Edited\ntext ',draft:null})
  const api=summaryApi({get:vi.fn(),post200})
  expect((await api.decide(draft,'accept',' Edited\ntext ')).savedComment).toBe(' Edited\ntext ')
  expect(post200.mock.calls[0][1]).toMatchObject({text:' Edited\ntext ',expected_comment:'Existing',draft_id:'7'})
  await expect(api.decide(draft,'accept','different')).rejects.toThrow()
})
it('sends no draft text on discard and keeps the returned saved comment',async()=>{
  const post200=vi.fn().mockResolvedValue({submission_id:'21',locked:false,decision:'Discarded',saved_comment:'Existing',draft:null})
  expect((await summaryApi({get:vi.fn(),post200}).decide(draft,'discard','unsaved text')).savedComment).toBe('Existing')
  expect(post200.mock.calls[0][1].text).toBeNull()
})
