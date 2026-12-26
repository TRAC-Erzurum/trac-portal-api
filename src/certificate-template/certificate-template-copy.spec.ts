import { CertificateTemplateService } from './certificate-template.service';

describe('CertificateTemplateService.copy', () => {
  it('gives the copy its own image file', async () => {
    const source = {
      id: 'source',
      branchId: 'branch',
      name: 'Template',
      imagePath: '/uploads/certificate-templates/source.png',
      elements: [],
    };
    const templates = {
      findOne: jest.fn().mockResolvedValue(source),
      create: jest.fn((data: object) => data),
      save: jest.fn((data: object) => Promise.resolve(data)),
    };
    const storage = {
      getWithContentType: jest
        .fn()
        .mockResolvedValue({ body: Buffer.from('x') }),
      putBytes: jest.fn(),
    };
    const service = new CertificateTemplateService(
      templates as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      storage as never,
    );

    const copy = await service.copy('source', 'branch', {}, 'a@example.com');

    expect(copy.imagePath).not.toBe(source.imagePath);
    expect(storage.putBytes).toHaveBeenCalledWith(
      copy.imagePath.slice(1),
      Buffer.from('x'),
      undefined,
    );
  });
});
