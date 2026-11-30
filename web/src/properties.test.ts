import { parseProperties } from './properties'

describe('parseProperties', () => {
  it('reads key=value lines and trims spaces', () => {
    expect(parseProperties('APP_NAME = inutri\nOTHER=x=y\n')).toEqual({ APP_NAME: 'inutri', OTHER: 'x=y' })
  })

  it('skips blank lines, comments and lines without a key', () => {
    expect(parseProperties('\n# comment\n=nothing\nAPP_NAME=inutri\r\n')).toEqual({ APP_NAME: 'inutri' })
  })
})
