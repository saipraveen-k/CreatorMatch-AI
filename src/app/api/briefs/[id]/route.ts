import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '../../../../lib/mongodb';
import { BriefModel } from '../../../../lib/models/Brief';
import { CreatorModel } from '../../../../lib/models/Creator';
import { INITIAL_BRIEFS, MOCK_CREATORS } from '../../../../data/mockData';
import { apiError, getAuthenticatedUser, requireUser } from '../../../../lib/serverAuth';

// Leaves out the owner, ID and applicant count, which a brand must not be able to rewrite.
const EDITABLE_FIELDS = [
  'title', 'description', 'contentType', 'style', 'aspectRatio', 'duration', 'commercialUse', 'budget', 'deadline',
  'requiredTools', 'deliverables', 'visibility', 'status', 'assignedCreatorId', 'assignedCreatorName',
] as const;

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!id) {
      return NextResponse.json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Brief ID parameter is required.' }
      }, { status: 400 });
    }

    const authUser = await getAuthenticatedUser(req);
    const conn = await connectToDatabase();
    let brief: any = null;

    if (conn) {
      brief = await BriefModel.findOne({ id }).lean();
    }

    if (!brief) {
      brief = INITIAL_BRIEFS.find(b => b.id === id) || null;
    }

    if (!brief) {
      return NextResponse.json({
        success: false,
        error: { code: 'NOT_FOUND', message: `Brief with ID "${id}" not found.` }
      }, { status: 404 });
    }

    // Privacy guard: private briefs can only be viewed by the assigned creator or creating brand
    if (brief.visibility === 'private') {
      const isAuthorizedCreator = authUser && brief.assignedCreatorId && authUser.id === brief.assignedCreatorId;
      const isAuthorizedBrand = authUser && brief.brandId && authUser.id === brief.brandId;

      if (!isAuthorizedCreator && !isAuthorizedBrand) {
        return NextResponse.json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'You do not have permission to view this private brief assignment.' }
        }, { status: 403 });
      }
    }

    return NextResponse.json({ success: true, brief });

  } catch (err: any) {
    return NextResponse.json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err.message }
    }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const { user, denied } = await requireUser(req, 'brand');
    if (denied) return denied;

    if (!id) {
      return NextResponse.json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Brief ID parameter is required.' }
      }, { status: 400 });
    }

    const conn = await connectToDatabase();
    const current: any =
      (conn && (await BriefModel.findOne({ id }).lean())) || INITIAL_BRIEFS.find((b) => b.id === id);
    if (!current) return apiError(404, 'NOT_FOUND', `Brief with ID "${id}" not found.`);
    if (current.brandId !== user.id) {
      return apiError(403, 'FORBIDDEN', 'You can only change your own briefs.');
    }

    const updates: Record<string, any> = {};
    for (const field of EDITABLE_FIELDS) {
      if (body[field] !== undefined) updates[field] = body[field];
    }

    // Resolve creator name if assignedCreatorId is provided
    if (updates.assignedCreatorId && !updates.assignedCreatorName) {
      try {
        if (conn) {
          const cDoc = await CreatorModel.findOne({ id: updates.assignedCreatorId }).lean();
          if (cDoc) updates.assignedCreatorName = (cDoc as any).name;
        }
      } catch (e) {}
      if (!updates.assignedCreatorName) {
        const mock = MOCK_CREATORS.find(c => c.id === updates.assignedCreatorId);
        if (mock) updates.assignedCreatorName = mock.name;
      }
    }

    if (conn) {
      const updated = await BriefModel.findOneAndUpdate(
        { id },
        { $set: updates },
        { returnDocument: 'after', runValidators: true }
      ).lean();

      if (updated) {
        return NextResponse.json({ success: true, brief: updated });
      }
    }

    return NextResponse.json({
      success: true,
      briefId: id,
      updatedFields: Object.keys(updates),
      message: 'Brief updated successfully.'
    });

  } catch (err: any) {
    return NextResponse.json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err.message }
    }, { status: 500 });
  }
}
