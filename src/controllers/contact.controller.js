import { HTTP_STATUS } from '../constants/httpStatus.js';
import { contactService as defaultContactService } from '../services/contact.service.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/**
 * Factory for public contact inquiry HTTP handlers.
 */
export function createContactController(service = defaultContactService) {
  return {
    submitInquiry: asyncHandler(async (req, res) => {
      const result = await service.submitInquiry(req.body);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Your inquiry has been sent successfully.', result));
    }),
  };
}

export const contactController = createContactController();
